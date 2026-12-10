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

    function create(intensity, getPlayback) {
        const audio = document.getElementById("bgMusic");
        const input = document.getElementById("musicFile");
        const status = document.getElementById("musicStatus");
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
        const initialSource = new URL(audio.src, window.location.href);
        const sameOriginSource = /^https?:$/.test(initialSource.protocol) && initialSource.origin === window.location.origin;
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        const levels = { bass: 0, mid: 0, treble: 0, pulse: 0 };
        const strength = Number.isFinite(intensity) ? Math.min(2, Math.max(0, intensity)) : 1;
        let graph;
        let canAnalyse = Boolean(AudioContext && strength);
        let drumFloor;
        let importedUrl = "";
        let cancelImport;
        let preparingIntro = false;
        let currentTrackName = "";
        let statusTimer;

        function prepareAnalysis() {
            // file:// 媒体资源可能被 Web Audio 静音。用户选取的 Blob 和同源 HTTP 音频可分析。
            if (!canAnalyse || (!importedUrl && !sameOriginSource)) return;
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
            if (audio.error) return Promise.resolve(false);
            prepareAnalysis();
            return audio.play().then(() => true, () => false);
        }

        function pause() {
            audio.pause();
        }

        function toggle() {
            if (audio.paused) play();
            else pause();
        }

        function seek(seconds, wrap = false) {
            if (audio.error) return;
            drumFloor = undefined;
            const duration = audio.duration;
            if (wrap && Number.isFinite(duration) && duration > 0) {
                audio.currentTime = seconds % duration;
                return;
            }
            audio.currentTime = seconds;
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

        function showDefaultTrack() {
            if (!importedUrl && audio.readyState >= 1) {
                setTrackName(initialSource.pathname.split("/").pop());
            }
        }

        function pickTrack() {
            if (!document.fullscreenElement) input.click();
        }

        audio.addEventListener("loadedmetadata", showDefaultTrack);
        showDefaultTrack();
        input.addEventListener("change", () => {
            const file = input.files[0];
            input.value = "";
            if (!file) return;
            cancelImport?.();

            // 先确认新文件可播放，避免选择失败时中断正在播放的音乐。
            const url = URL.createObjectURL(file);
            const probe = document.createElement("audio");
            const controller = new AbortController();
            const listeners = { once: true, signal: controller.signal };
            function releaseProbe() {
                controller.abort();
                probe.removeAttribute("src");
                probe.load();
                cancelImport = undefined;
            }
            cancelImport = () => {
                releaseProbe();
                URL.revokeObjectURL(url);
            };

            probe.addEventListener("canplay", () => {
                const duration = probe.duration;
                releaseProbe();
                const previous = importedUrl;
                const { seconds, playing, wrap = true } = getPlayback(duration);
                const continuePlaying = playing || (wrap && !audio.paused && !audio.ended);
                importedUrl = url;
                audio.src = url;
                if (previous) URL.revokeObjectURL(previous);
                const position = wrap && Number.isFinite(duration) && duration > 0 ? seconds % duration : seconds;
                seek(position);
                setTrackName(file.name);
                if (continuePlaying && !preparingIntro) play();
            }, listeners);
            probe.addEventListener("error", () => {
                cancelImport();
                showImportError();
            }, listeners);
            probe.preload = "auto";
            probe.src = url;
        });
        audio.addEventListener("error", () => {
            if (importedUrl && audio.currentSrc === importedUrl) {
                setTrackName("");
                showImportError();
            }
        });

        return { play, pause, toggle, seek, cueIntro, begin, updateSpectrum, pickTrack };
    }

    return { create };
})();
