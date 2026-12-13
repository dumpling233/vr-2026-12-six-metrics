const RockRadarAudio = (() => {
    "use strict";

    function clampUnit(value) {
        return Math.min(1, Math.max(0, value));
    }

    function bandEnergy(bins, { start, end }) {
        let sum = 0;
        let peak = 0;
        for (let index = start; index < end; index++) {
            const amplitude = clampUnit((bins[index] + 76) / 56);
            sum += amplitude * amplitude;
            peak = Math.max(peak, amplitude);
        }
        return 0.65 * Math.sqrt(sum / (end - start)) + 0.35 * peak;
    }

    function bandPower(bins, { start, end }) {
        let power = 0;
        for (let index = start; index < end; index++) {
            power += 10 ** (bins[index] / 10);
        }
        return power;
    }

    function smooth(current, target, elapsed, rise = 38, fall = 185) {
        const duration = target > current ? rise : fall;
        return target + (current - target) * Math.exp(-elapsed / duration);
    }

    function create(intensity, getPlayback, onDefaultDuration = () => {}) {
        const audio = document.getElementById("bgMusic");
        const input = document.getElementById("musicFile");
        const status = document.getElementById("musicStatus");
        const orderDialog = document.getElementById("playlistOrder");
        const orderList = orderDialog.querySelector("ol");
        let chosenFiles = [];

        function showPlaylistOrder() {
            orderList.replaceChildren();
            chosenFiles.forEach((file, index) => {
                const row = document.createElement("li");
                const name = document.createElement("span");
                name.textContent = file.name;
                row.append(name);
                for (const direction of [-1, 1]) {
                    const button = document.createElement("button");
                    const target = index + direction;
                    button.type = "button";
                    button.textContent = direction < 0 ? "↑" : "↓";
                    button.setAttribute("aria-label", (direction < 0 ? "上移 " : "下移 ") + file.name);
                    button.disabled = target < 0 || target >= chosenFiles.length;
                    button.addEventListener("click", () => {
                        [chosenFiles[index], chosenFiles[target]] = [chosenFiles[target], chosenFiles[index]];
                        showPlaylistOrder();
                        const controls = orderList.children[target].querySelectorAll("button");
                        const preferred = controls[direction < 0 ? 0 : 1];
                        (preferred.disabled ? controls[direction < 0 ? 1 : 0] : preferred).focus();
                    });
                    row.append(button);
                }
                orderList.append(row);
            });
        }

        orderDialog.addEventListener("close", () => {
            const files = chosenFiles;
            chosenFiles = [];
            orderList.replaceChildren();
            if (orderDialog.returnValue === "apply") importPlaylist(files);
        });
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
        const initialSource = new URL(audio.src, window.location.href);
        const sameOriginSource = /^https?:$/.test(initialSource.protocol) && initialSource.origin === window.location.origin;
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        const levels = { bass: 0, mid: 0, treble: 0, pulse: 0 };
        const strength = Number.isFinite(intensity) ? Math.min(2, Math.max(0, intensity)) : 1;
        let graph;
        let canAnalyse = Boolean(AudioContext && strength);
        let drumFloor;
        let tracks = [];
        let trackIndex = 0;
        let playlistDuration = 0;
        let importController;
        let wantsPlayback = false;
        let playbackRequest = 0;
        let playlistEnded = false;
        let pendingTime = null;
        let preparingIntro = false;
        let currentTrackName = "";
        let statusTimer;

        function prepareAnalysis() {
            // file:// 媒体资源可能被 Web Audio 静音。用户选取的 Blob 和同源 HTTP 音频可分析。
            if (!canAnalyse || (!tracks.length && !sameOriginSource)) return;
            if (!graph) {
                let context;
                try {
                    context = new AudioContext();
                    const analyser = context.createAnalyser();
                    analyser.fftSize = 2048;
                    analyser.smoothingTimeConstant = 0;
                    const bins = new Float32Array(analyser.frequencyBinCount);
                    const binWidth = context.sampleRate / analyser.fftSize;
                    const bands = [[40, 180], [180, 2000], [2000, 10000], [180, 320]].map(([low, high]) => {
                        const start = Math.min(bins.length - 1, Math.ceil(low / binWidth));
                        const end = Math.min(bins.length, Math.max(start + 1, Math.ceil(high / binWidth)));
                        return { start, end };
                    });
                    analyser.connect(context.destination);
                    context.createMediaElementSource(audio).connect(analyser);
                    graph = { context, analyser, bins, bands };
                } catch {
                    canAnalyse = false;
                    context?.close().catch(() => {});
                    return;
                }
            }
            if (graph.context.state !== "running") graph.context.resume().catch(() => {});
        }

        function play() {
            if (playlistEnded) seek(0);
            if (audio.error) return Promise.resolve(false);
            const request = ++playbackRequest;
            wantsPlayback = true;
            prepareAnalysis();
            return audio.play().then(() => true, () => {
                if (request === playbackRequest) wantsPlayback = false;
                return false;
            });
        }

        function pause() {
            ++playbackRequest;
            wantsPlayback = false;
            audio.pause();
        }

        function finish() {
            pause();
            playlistEnded = tracks.length > 0;
        }

        function toggle() {
            if (wantsPlayback) pause();
            else play();
        }

        function switchTrack(index, time) {
            const track = tracks[index];
            trackIndex = index;
            drumFloor = undefined;
            pendingTime = track.start + time;
            if (audio.src !== track.url) {
                ++playbackRequest;
                audio.src = track.url;
                setTrackName(track.name);
            }
            audio.currentTime = time;
        }

        function seek(seconds, wrap = false) {
            if (!Number.isFinite(seconds) || seconds < 0) return;
            drumFloor = undefined;
            if (!tracks.length) {
                if (audio.error) return;
                const duration = audio.duration;
                audio.currentTime = wrap && Number.isFinite(duration) && duration > 0 ? seconds % duration : seconds;
                return;
            }

            const position = wrap ? seconds % playlistDuration : Math.min(seconds, playlistDuration);
            playlistEnded = position === playlistDuration;
            const match = tracks.findIndex(track => position < track.end);
            const index = match < 0 ? tracks.length - 1 : match;
            const resume = wantsPlayback && !playlistEnded && index !== trackIndex;
            switchTrack(index, position - tracks[index].start);
            if (playlistEnded) pause();
            else if (resume) play();
        }

        function readClock() {
            if (!tracks.length) return audio.currentTime;
            if (playlistEnded) return playlistDuration;
            const track = tracks[trackIndex];
            if (pendingTime !== null && (audio.readyState < 1 || audio.seeking)) return pendingTime;
            pendingTime = null;
            return track.start + Math.min(audio.currentTime, track.end - track.start);
        }

        function cueIntro() {
            preparingIntro = true;
            audio.muted = true;
            play().then(played => {
                if (played && preparingIntro) {
                    pause();
                    seek(0);
                }
            });
        }

        function begin(seconds) {
            preparingIntro = false;
            audio.muted = false;
            seek(seconds);
            play();
        }

        function updateSpectrum(elapsed) {
            const gain = reducedMotion.matches ? 0 : strength;
            let bass = 0;
            let mid = 0;
            let treble = 0;
            let pulse = 0;
            if (gain && graph?.context.state === "running" && !audio.paused && !audio.ended &&
                !audio.muted && !audio.seeking && audio.volume > 0 && audio.readyState >= 2) {
                const { analyser, bins, bands } = graph;
                const [bassBand, midBand, trebleBand, drumBodyBand] = bands;
                analyser.getFloatFrequencyData(bins);
                bass = bandEnergy(bins, bassBand);
                mid = bandEnergy(bins, midBand);
                treble = bandEnergy(bins, trebleBand);

                // 用未截顶的频谱捕捉鼓点。低频为主，少量低中频辅助识别鼓身的起音。
                const drumPower = bandPower(bins, bassBand) + 0.4 * bandPower(bins, drumBodyBand);
                const drumLevel = 10 * Math.log10(Math.max(drumPower, 1e-6));
                if (drumFloor !== undefined) {
                    const rise = drumLevel - drumFloor;
                    const audible = clampUnit((drumLevel + 54) / 14);
                    pulse = clampUnit((rise - 0.9) / 6.2) * audible;
                }
                drumFloor = smooth(drumFloor ?? drumLevel, drumLevel, elapsed, 90, 150);
            } else {
                drumFloor = undefined;
            }
            levels.bass = smooth(levels.bass, bass * gain, elapsed);
            levels.mid = smooth(levels.mid, mid * gain, elapsed);
            levels.treble = smooth(levels.treble, treble * gain, elapsed);
            levels.pulse = smooth(levels.pulse, pulse * gain, elapsed, 13, 110);
            return levels;
        }

        function setTrackName(name) {
            clearTimeout(statusTimer);
            currentTrackName = name;
            status.textContent = name;
        }

        function showImportError() {
            clearTimeout(statusTimer);
            status.textContent = "无法播放音频，请重新选择";
            statusTimer = setTimeout(() => {
                status.textContent = currentTrackName;
            }, 3000);
        }

        function readDefaultDuration() {
            if (tracks.length) return;
            const duration = audio.readyState >= 1 && Number.isFinite(audio.duration) && audio.duration > 0
                ? audio.duration : null;
            if (duration) setTrackName(initialSource.pathname.split("/").pop());
            onDefaultDuration(duration);
        }

        function pickTrack() {
            if (!document.fullscreenElement) input.click();
        }

        function probeDuration(url, signal) {
            return new Promise((resolve, reject) => {
                const probe = document.createElement("audio");
                function settle(duration, failure) {
                    signal.removeEventListener("abort", abort);
                    probe.oncanplay = null;
                    probe.onerror = null;
                    probe.removeAttribute("src");
                    probe.load();
                    if (failure) reject(failure);
                    else resolve(duration);
                }
                function abort() {
                    settle(null, signal.reason);
                }

                if (signal.aborted) {
                    abort();
                    return;
                }

                signal.addEventListener("abort", abort, { once: true });
                probe.oncanplay = () => {
                    if (Number.isFinite(probe.duration) && probe.duration > 0) settle(probe.duration);
                    else settle(null, new Error("Invalid audio duration."));
                };
                probe.onerror = () => settle(null, new Error("Unsupported audio."));
                probe.preload = "auto";
                probe.src = url;
            });
        }

        async function importPlaylist(files) {
            importController?.abort();
            const controller = new AbortController();
            importController = controller;
            const candidates = [];
            let duration = 0;
            try {
                for (const file of files) {
                    const url = URL.createObjectURL(file);
                    const track = { url, name: file.name, start: duration };
                    candidates.push(track);
                    duration += await probeDuration(url, controller.signal);
                    if (controller.signal.aborted) return;
                    track.end = duration;
                }

                const { seconds, playing, wrap = true } = getPlayback(duration, files.length, candidates[0].end);
                const continuePlaying = playing || (wrap && wantsPlayback && !playlistEnded && !audio.ended);
                const previous = tracks;
                pause();
                tracks = candidates;
                playlistDuration = duration;
                seek(seconds, wrap);
                for (const track of previous) URL.revokeObjectURL(track.url);
                if (continuePlaying && !preparingIntro && !playlistEnded) play();
            } catch {
                if (!controller.signal.aborted) showImportError();
            } finally {
                if (tracks !== candidates) {
                    for (const track of candidates) URL.revokeObjectURL(track.url);
                }
                if (importController === controller) importController = undefined;
            }
        }

        audio.addEventListener("loadedmetadata", readDefaultDuration);
        audio.addEventListener("durationchange", readDefaultDuration);
        // create() returns before invoking page code if metadata is already available.
        if (audio.readyState >= 1) queueMicrotask(readDefaultDuration);
        input.addEventListener("change", () => {
            const files = Array.from(input.files);
            input.value = "";
            if (files.length === 1) {
                importPlaylist(files);
            } else if (files.length > 1) {
                importController?.abort();
                chosenFiles = files;
                showPlaylistOrder();
                orderDialog.returnValue = "";
                orderDialog.showModal();
            }
        });
        audio.addEventListener("ended", () => {
            if (!audio.ended) return;
            const next = trackIndex + 1;
            if (next < tracks.length && wantsPlayback) {
                switchTrack(next, 0);
                play();
                return;
            }
            wantsPlayback = false;
            playlistEnded = tracks.length > 0 && next === tracks.length;
        });
        audio.addEventListener("error", () => {
            if (!audio.error) return;
            pause();
            if (!tracks.length) {
                readDefaultDuration();
                return;
            }
            onDefaultDuration(null);
            showImportError();
        });

        return {
            play, pause, finish, toggle, seek, cueIntro, begin, updateSpectrum, pickTrack,
            get currentTime() { return readClock(); },
            get paused() { return !wantsPlayback; },
            get ended() { return tracks.length ? playlistEnded : audio.ended; },
            get ready() { return playlistEnded || (audio.readyState >= 1 && !audio.seeking); },
        };
    }

    return { create };
})();
