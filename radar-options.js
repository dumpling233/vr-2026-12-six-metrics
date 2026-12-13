const RockRadar = (() => {
    "use strict";

    const rankStyles = [
        { text: "1st", color: "#ffda72" },
        { text: "2nd", color: "#dbe8f5" },
        { text: "3rd", color: "#efab78" },
    ];

    function checkNumericArray(values, count, label) {
        if (!Array.isArray(values) || values.length !== count ||
            !Array.from(values).every(Number.isFinite)) {
            throw new Error(label + " 必须包含 " + count + " 个有限数值。");
        }
    }

    function assignAxisRanks(entries, count) {
        for (let axis = 0; axis < count; axis++) {
            const ordered = entries.slice().sort((first, second) => second.points[axis] - first.points[axis]);
            let previousValue;
            let rank = 0;
            for (const [position, entry] of ordered.entries()) {
                const value = entry.points[axis];
                if (value !== previousValue) rank = position + 1;
                if (rank > rankStyles.length) break;
                entry.axisRanks[axis] = rank;
                previousValue = value;
            }
        }
    }

    function assignRevenueRanks(entries) {
        const ordered = entries.filter(entry => Number.isFinite(entry.totalRevenue))
            .sort((first, second) => second.totalRevenue - first.totalRevenue);
        let rank = 0;
        for (const [index, entry] of ordered.entries()) {
            if (entry.totalRevenue !== ordered[index - 1]?.totalRevenue) rank = index + 1;
            entry.revenueRank = rank;
        }
    }

    function updateRevenueRank(element, rank) {
        element.hidden = rank === null;
        element.textContent = rank === null ? "" : "#" + rank;
        element.style.setProperty("--rank-color", rankStyles[rank - 1]?.color ?? "");
    }

    function preloadVisualAssets(bands, mvpNames) {
        const avatars = new Map();
        const backgrounds = new Map();
        const extensions = ["webp", "jpg", "png", "jpeg"];
        const names = [...new Set(bands.map(band => band.name))];
        const requests = names.map(name => ({ name, file: name, images: avatars }));
        for (const name of new Set(mvpNames)) {
            requests.push({ name, file: name + "1", images: backgrounds });
        }

        function loadImage(url) {
            return new Promise(resolve => {
                const image = new Image();
                const timeout = setTimeout(() => {
                    finish(null);
                    image.removeAttribute("src");
                }, 8000);

                function finish(loaded) {
                    clearTimeout(timeout);
                    image.onload = null;
                    image.onerror = null;
                    resolve(loaded);
                }

                image.onload = async () => {
                    // 已经加载的图片在解码失败时仍可由浏览器按常规方式显示。
                    try {
                        await image.decode();
                    } catch {}
                    finish(image);
                };
                image.onerror = () => finish(null);
                image.src = url;
            });
        }

        async function preloadWorker() {
            for (let request = requests.shift(); request; request = requests.shift()) {
                const path = "./pic/" + encodeURIComponent(request.file);
                for (const extension of extensions) {
                    const image = await loadImage(path + "." + extension);
                    if (!image) continue;
                    request.images.set(request.name, image);
                    break;
                }
            }
        }

        const ready = Promise.all(Array.from({ length: Math.min(8, requests.length) }, preloadWorker));
        return {
            ready,
            getAvatar: name => avatars.get(name),
            getMvp: name => backgrounds.get(name),
        };
    }

    function createBandPanel(config, visualAssets) {
        const panel = document.getElementById("bandInfo");
        const name = document.getElementById("bandName");
        const rankBlock = document.getElementById("bandRankBlock");
        const rank = document.getElementById("bandRank");
        const photoPlaceholder = document.getElementById("bandPhoto");
        let photo = photoPlaceholder;
        const details = document.getElementById("bandDetails");
        const desc = document.getElementById("bandDesc");
        const descContainer = document.getElementById("bandDescContainer");
        const animated = [name, rankBlock, descContainer];

        document.documentElement.style.setProperty("--band-photo-size", config.IMAGE_MAX_SIZE + "px");

        const visibleMetrics = config.DETAIL_METRICS.filter(metric => metric.key !== "fansCount");
        const rows = visibleMetrics.map(metric => {
            const row = document.createElement("div");
            const label = document.createElement("dt");
            const cell = document.createElement("dd");
            const value = document.createElement("span");
            const unit = document.createElement("span");
            const format = new Intl.NumberFormat("zh-CN", {
                maximumFractionDigits: metric.decimals ?? 0,
                signDisplay: metric.signed ? "exceptZero" : "auto",
            });

            row.className = "band-detail";
            label.textContent = metric.label;
            value.className = "band-detail-value";
            unit.className = "band-detail-unit";
            const configuredUnit = metric.unit ?? "";
            unit.textContent = metric.key === "hourlyPay" && configuredUnit === "元/小时" ? "元" : configuredUnit;
            cell.append(value, unit);
            row.append(label, cell);
            details.append(row);
            return { metric, format, value, unit, from: null, to: null, current: null, zeroText: format.format(0) };
        });
        details.hidden = rows.length === 0;

        function fadeOut() {
            for (const element of animated) {
                element.style.animation = "none";
                element.classList.add("fade-out");
            }
            photo.classList.remove("is-visible");
        }

        function renderDetails(progress) {
            for (const row of rows) {
                const { from, to, metric, format, value, zeroText } = row;
                const number = from === to || progress >= 1 ? to : (1 - progress) * from + progress * to;
                row.current = number;
                const text = number === null ? "—" : format.format(number);
                if (text === value.textContent) continue;

                value.textContent = text;
                if (metric.colorBySign) {
                    const sign = text === zeroText ? 0 : Math.sign(number ?? 0);
                    value.classList.toggle("is-profit", sign > 0);
                    value.classList.toggle("is-loss", sign < 0);
                }
            }
        }

        function show(band, animateDetails) {
            panel.hidden = false;
            name.textContent = band.name;
            name.title = band.name;
            rankBlock.hidden = band.revenueRank === null;
            updateRevenueRank(rank, band.revenueRank);
            descContainer.hidden = !config.SHOW_DESC || !band.desc;
            desc.innerHTML = band.desc ?? "";

            for (const row of rows) {
                const number = band.details?.[row.metric.key];
                row.to = Number.isFinite(number) ? number : null;
                row.from = animateDetails && row.current !== null && row.to !== null ? row.current : row.to;
                row.unit.style.visibility = row.to === null ? "hidden" : "";
            }
            renderDetails(0);

            for (const element of animated) {
                element.classList.remove("fade-out");
                element.style.animation = "";
            }

            const nextPhoto = visualAssets.getAvatar(band.name) ?? photoPlaceholder;
            nextPhoto.id = "bandPhoto";
            nextPhoto.className = "band-photo";
            nextPhoto.alt = "";
            if (photo !== nextPhoto) photo.replaceWith(nextPhoto);
            photo = nextPhoto;

            if (photo !== photoPlaceholder) {
                // 先应用入场初始状态，再与名字一起开始动画。
                void photo.offsetWidth;
                photo.classList.add("is-visible");
            }
        }

        return { fadeOut, show, renderDetails };
    }

    function buildTimeline(entries, trackDuration = null, openingDuration = 0) {
        const originalDuration = entries.reduce((sum, entry) => sum + entry.duration, 0);
        // 音轨短到放不下完整片头时，保留整段正片。
        const startTime = trackDuration !== null && trackDuration <= openingDuration ? 0 : openingDuration;
        const duration = trackDuration ?? (startTime + originalDuration);
        let accumulated = 0;
        let end = startTime;
        const segments = entries.map((entry, bandIndex) => {
            const start = end;
            accumulated += entry.duration;
            end = trackDuration === null
                ? startTime + accumulated
                : startTime + (accumulated / originalDuration) * (duration - startTime);
            if (bandIndex === entries.length - 1) end = duration;
            return { start, end, bandIndex };
        });
        return { duration, segments };
    }

    function bindPlaybackGestures(scene, togglePlayback, pickTrack, swipe) {
        const controls = "a, button, input, select, textarea, [contenteditable]";
        const longPressDuration = 500;
        let mouseStart;
        let touchStart;
        let firstTap;
        let lastTouchEnd = -Infinity;

        const distance = (from, to) => Math.hypot(to.clientX - from.clientX, to.clientY - from.clientY);

        function chooseTrack(event) {
            firstTap = undefined;
            event.preventDefault();
            // 在松开时打开选择器，触屏浏览器需要这次用户手势才能打开文件。
            pickTrack();
        }

        scene.addEventListener("pointerdown", event => {
            if (event.pointerType === "mouse" && event.button === 0 && !event.target.closest(controls)) {
                mouseStart = event;
            }
        });
        scene.addEventListener("pointermove", event => {
            if (mouseStart && event.pointerId === mouseStart.pointerId && distance(mouseStart, event) > 12) {
                mouseStart = undefined;
            }
        });
        scene.addEventListener("pointerup", event => {
            if (!mouseStart || event.pointerId !== mouseStart.pointerId || event.button !== 0) return;
            const start = mouseStart;
            mouseStart = undefined;
            if (event.timeStamp - start.timeStamp >= longPressDuration && distance(start, event) <= 12) {
                chooseTrack(event);
            }
        });
        scene.addEventListener("pointercancel", event => {
            if (event.pointerId === mouseStart?.pointerId) mouseStart = undefined;
        });
        scene.addEventListener("pointerleave", event => {
            if (event.pointerId === mouseStart?.pointerId) mouseStart = undefined;
        });
        scene.addEventListener("contextmenu", event => {
            if (touchStart || event.pointerType === "touch") event.preventDefault();
        });
        scene.addEventListener("dblclick", event => {
            // 某些触屏浏览器也会为同一次手势生成鼠标双击。
            if (event.timeStamp - lastTouchEnd < 500 || event.target.closest(controls)) return;
            event.preventDefault();
            togglePlayback();
        });

        scene.addEventListener("touchstart", event => {
            if (event.touches.length !== 1 || event.target.closest(controls)) {
                if (touchStart?.scrubbing) swipe.cancel();
                touchStart = undefined;
                firstTap = undefined;
                return;
            }
            touchStart = { point: event.changedTouches[0], time: event.timeStamp };
        }, { passive: true });

        function swipeFraction(start, point) {
            const width = scene.getBoundingClientRect().width;
            return width > 0 ? (point.clientX - start.point.clientX) / width : 0;
        }

        function isHorizontal(start, point) {
            const x = Math.abs(point.clientX - start.point.clientX);
            const y = Math.abs(point.clientY - start.point.clientY);
            return x >= 24 && x > y * 1.5;
        }

        scene.addEventListener("touchmove", event => {
            const start = touchStart;
            const point = event.changedTouches[0];
            if (!start || event.touches.length !== 1 || point.identifier !== start.point.identifier) return;
            if (distance(start.point, point) > 14) {
                start.moved = true;
                firstTap = undefined;
            }
            if (swipe && (start.scrubbing || isHorizontal(start, point))) {
                start.scrubbing = true;
                swipe.preview(swipeFraction(start, point));
            }
        }, { passive: true });

        scene.addEventListener("touchend", event => {
            lastTouchEnd = event.timeStamp;
            const start = touchStart;
            touchStart = undefined;
            const point = event.changedTouches[0];
            if (!start || event.touches.length || point.identifier !== start.point.identifier) {
                if (start?.scrubbing) swipe.cancel();
                firstTap = undefined;
                return;
            }

            if (swipe && (start.scrubbing || isHorizontal(start, point))) {
                firstTap = undefined;
                event.preventDefault();
                swipe.commit(swipeFraction(start, point));
                return;
            }

            if (start.moved || distance(start.point, point) > 14) {
                firstTap = undefined;
                return;
            }

            const duration = event.timeStamp - start.time;
            if (duration >= longPressDuration) {
                chooseTrack(event);
                return;
            }
            if (duration > 350) {
                firstTap = undefined;
                return;
            }

            if (firstTap && event.timeStamp - firstTap.time <= 450 && distance(point, firstTap.point) <= 32) {
                firstTap = undefined;
                togglePlayback();
            } else {
                firstTap = { point, time: event.timeStamp };
            }
        }, { passive: false });

        scene.addEventListener("touchcancel", () => {
            if (touchStart?.scrubbing) swipe.cancel();
            touchStart = undefined;
            firstTap = undefined;
        }, { passive: true });
    }

    function bindTimeline(timeline, getState, seek) {
        const tooltip = timeline.querySelector(".timeline-tooltip");
        const rank = tooltip.querySelector(".timeline-rank");
        const name = tooltip.querySelector(".timeline-name");
        const clock = tooltip.querySelector(".timeline-time");
        let drag = false;
        let swipeStart;

        function render(fraction, band, time) {
            const elapsed = Math.floor(time / 1000);
            const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0");
            const seconds = String(elapsed % 60).padStart(2, "0");
            timeline.style.setProperty("--preview-position", fraction * 100 + "%");
            timeline.style.setProperty("--preview-color", band.color);
            updateRevenueRank(rank, band.revenueRank);
            name.textContent = band.name;
            clock.textContent = minutes + ":" + seconds;
            timeline.classList.add("is-previewing");
        }

        function preview(time, state) {
            const target = Math.min(state.duration, Math.max(0, time));
            render(target / state.duration, state.bandAt(target), target);
            return target;
        }

        function previewPointer(event) {
            const rect = timeline.getBoundingClientRect();
            const state = getState();
            return preview((event.clientX - rect.left) / rect.width * state.duration, state);
        }

        function hide() {
            timeline.classList.remove("is-previewing");
        }

        timeline.addEventListener("mousedown", event => {
            if (event.button !== 0) return;
            drag = true;
            seek(previewPointer(event), true);
        });
        timeline.addEventListener("mousemove", event => {
            if (!drag && swipeStart === undefined) previewPointer(event);
        });
        window.addEventListener("mousemove", event => {
            if (drag) seek(previewPointer(event), true);
        });
        timeline.addEventListener("mouseleave", () => {
            if (!drag && swipeStart === undefined) hide();
        });
        window.addEventListener("mouseup", () => {
            if (!drag) return;
            drag = false;
            hide();
        });

        function previewSwipe(fraction) {
            const state = getState();
            if (!state.started) return;
            swipeStart ??= state.currentTime;
            const target = swipeStart + fraction * state.duration;
            return timeline.clientWidth ? preview(target, state) : Math.min(state.duration, Math.max(0, target));
        }

        function cancelSwipe() {
            swipeStart = undefined;
            hide();
        }

        return {
            preview: previewSwipe,
            commit(fraction) {
                const target = previewSwipe(fraction);
                cancelSwipe();
                if (target !== undefined) seek(target, false, true);
            },
            cancel: cancelSwipe,
        };
    }

    function createAxisRankTransition() {
        let entering = [];
        let exiting = [];
        let startedAt = 0;
        let enterDuration = 1;
        let exitDuration = 1;
        let outgoingOpacity = 0;

        function change(ranks, remainingTime) {
            const now = performance.now();
            const previousProgress = Math.min(1, (now - startedAt) / enterDuration);
            outgoingOpacity = 1 - (1 - previousProgress) ** 3;
            exiting = entering;
            entering = ranks;
            startedAt = now;
            enterDuration = Math.max(1, Math.min(490, remainingTime * 0.62));
            exitDuration = Math.max(1, Math.min(240, remainingTime * 0.32));
        }

        function frame(still, sparks) {
            const elapsed = performance.now() - startedAt;
            return {
                entering,
                exiting,
                enter: still ? 1 : Math.min(1, elapsed / enterDuration),
                exit: still ? 1 : Math.min(1, elapsed / exitDuration),
                outgoingOpacity,
                sparks: sparks && !still,
            };
        }

        return { change, frame };
    }

    function prepare(presets, name) {
        const preset = presets[name];
        const config = { ...presets.shared, ...preset.options };
        config.TIMING_MODE ??= "fixed";
        if (config.TIMING_MODE !== "fixed" && config.TIMING_MODE !== "music") {
            throw new Error('TIMING_MODE 须为 "fixed" 或 "music"。');
        }
        config.DEFAULT_DURATION = Number(config.DEFAULT_DURATION ?? 5000);
        if (!Number.isFinite(config.DEFAULT_DURATION) || config.DEFAULT_DURATION <= 0) {
            throw new Error("DEFAULT_DURATION 须为大于 0 的毫秒数。");
        }
        const labels = config.DIM_NAMES;
        if (!Array.isArray(labels) || labels.length < 3 ||
            !Array.from(labels).every(label => typeof label === "string" && label.trim())) {
            throw new Error("DIM_NAMES 至少要包含三个维度名称。");
        }
        config.DETAIL_METRICS ??= [];
        if (!Array.isArray(config.DETAIL_METRICS) || config.DETAIL_METRICS.some(metric =>
            typeof metric?.key !== "string" || !metric.key.trim() ||
            typeof metric.label !== "string" || !metric.label.trim() ||
            (metric.decimals != null && (!Number.isInteger(metric.decimals) || metric.decimals < 0 || metric.decimals > 20))
        )) {
            throw new Error("DETAIL_METRICS 需要有效的 key 和 label，小数位数须在 0 到 20 之间。");
        }
        const count = labels.length;
        if (config.DIM_UNITS == null) {
            // 兼容旧预设尾部的全角或半角单位括号。
            const parts = labels.map(label => {
                const match = label.match(/^(.+?)\s*(?:（([^（）]+)）|\(([^()]+)\))\s*$/u);
                const title = match?.[1].trim();
                return title ? [title, (match[2] ?? match[3]).trim()] : [label, ""];
            });
            config.DIM_NAMES = parts.map(([title]) => title);
            config.DIM_UNITS = parts.map(([, unit]) => unit);
        } else if (!Array.isArray(config.DIM_UNITS) || config.DIM_UNITS.length !== count ||
            !Array.from(config.DIM_UNITS).every(unit => typeof unit === "string")) {
            throw new Error("DIM_UNITS 须与 DIM_NAMES 等长，每项填写单位或空字符串。");
        } else {
            config.DIM_UNITS = config.DIM_UNITS.map(unit => unit.trim());
        }
        config.VERTEX_COUNT = count;
        checkNumericArray(config.MIN_SCORES, count, "MIN_SCORES");
        if (!Number.isFinite(config.IMAGE_MAX_SIZE) || config.IMAGE_MAX_SIZE <= 0) {
            throw new Error("IMAGE_MAX_SIZE 必须是正数。");
        }

        if (config.REFERENCE_VALUES != null) {
            checkNumericArray(config.REFERENCE_VALUES, count, "REFERENCE_VALUES");
            const position = config.REFERENCE_POSITION;
            if (!Number.isFinite(position) || position <= 0 || position > 1) {
                throw new Error("REFERENCE_POSITION 必须大于 0 且不超过 1。");
            }
            config.BASE_MAX_SCORES = config.REFERENCE_VALUES.map((value, index) => {
                const min = config.MIN_SCORES[index];
                return min + (value - min) / position;
            });
        }
        checkNumericArray(config.BASE_MAX_SCORES, count, "BASE_MAX_SCORES");
        if (config.BASE_MAX_SCORES.some((max, index) => {
            const span = max - config.MIN_SCORES[index];
            return !Number.isFinite(span) || span <= 0;
        })) {
            throw new Error("每轴的参考值或外圈值必须大于该轴下限。");
        }

        if (!Array.isArray(preset.entries) || !preset.entries.length) {
            throw new Error("entries 至少要包含一个展示条目。");
        }
        const entries = Array.from(preset.entries, entry => {
            if (typeof entry?.name !== "string" || !entry.name.trim()) {
                throw new Error("每个展示条目都需要 name。");
            }
            checkNumericArray(entry.points, count, entry.name + " 的 points");
            return { ...entry, axisRanks: [], revenueRank: null };
        });
        if (config.SHOW_AXIS_RANKS !== false) assignAxisRanks(entries, count);
        if (config.SHOW_REVENUE_RANK) assignRevenueRanks(entries);
        if (config.SORT_BY_TOTAL_REVENUE) {
            entries.sort((first, second) => {
                const firstHasRevenue = Number.isFinite(first.totalRevenue);
                const secondHasRevenue = Number.isFinite(second.totalRevenue);
                if (!firstHasRevenue || !secondHasRevenue) return Number(secondHasRevenue) - Number(firstHasRevenue);
                return first.totalRevenue - second.totalRevenue;
            });
        }

        return { config, entries, mvp: preset.mvp ?? [] };
    }

    function traceRing(ctx, centerX, centerY, radius, count) {
        ctx.beginPath();
        for (let index = 0; index < count; index++) {
            const angle = -Math.PI / 2 + index * (2 * Math.PI / count);
            const x = centerX + radius * Math.cos(angle);
            const y = centerY + radius * Math.sin(angle);
            if (index === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.closePath();
    }

    function drawReferenceOutline(ctx, centerX, centerY, outerRadius, config) {
        ctx.save();
        traceRing(ctx, centerX, centerY, outerRadius * config.REFERENCE_POSITION, config.VERTEX_COUNT);
        ctx.strokeStyle = "rgba(218, 226, 237, 0.88)";
        ctx.lineWidth = 3;
        ctx.setLineDash([9, 7]);
        ctx.stroke();
        ctx.restore();
    }

    function resizeCanvasBuffer(canvas, width, height, minimumDensity = 1) {
        const density = (window.devicePixelRatio || 1) * (window.visualViewport?.scale ?? 1);
        const bufferDensity = Math.min(Math.max(density, minimumDensity), 4096 / Math.max(width, height));
        const bufferWidth = Math.max(1, Math.round(width * bufferDensity));
        const bufferHeight = Math.max(1, Math.round(height * bufferDensity));
        if (canvas.width !== bufferWidth) canvas.width = bufferWidth;
        if (canvas.height !== bufferHeight) canvas.height = bufferHeight;
        return { densityX: bufferWidth / width, densityY: bufferHeight / height };
    }

    function watchCanvasDensity(resize) {
        function watchPixelRatio() {
            const query = window.matchMedia("(resolution: " + (window.devicePixelRatio || 1) + "dppx)");
            query.addEventListener("change", () => {
                watchPixelRatio();
                resize();
            }, { once: true });
        }

        window.addEventListener("resize", resize);
        window.visualViewport?.addEventListener("resize", resize);
        document.addEventListener("fullscreenchange", resize);
        watchPixelRatio();
    }

    function createParticleField(canvas, config, colorWithAlpha) {
        const ctx = canvas.getContext("2d");
        const viewport = window.visualViewport;
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
        const sparks = [];
        const nebulae = [];
        let width, height, effectScale, aspectScale;

        class Particle {
            constructor(near) {
                this.near = near;
                this.reset(true);
            }

            reset(initial = false) {
                const fromTop = Math.random() > 0.5;
                const edgeOffset = 100 * effectScale / height;
                this.x = Math.random();
                this.y = fromTop ? -edgeOffset : 1 + edgeOffset;
                if (initial) this.y = Math.random();
                this.vx = (Math.random() - 0.5) * (this.near ? 1 : 0.5);
                const verticalSpeed = this.near ? Math.random() * 1.5 + 0.5 : Math.random() * 0.4 + 0.2;
                this.vy = (fromTop ? 1 : -1) * verticalSpeed;
                this.size = this.near ? Math.random() * 2 + 1 : Math.random() * 5 + 5;
            }

            draw(sound, fade, frameStep, coreColor, glowColor) {
                const depth = this.near ? 1 : 0.45;
                const speed = (1 + sound.bass * 0.6 * depth) * frameStep;
                this.x += this.vx * speed / width;
                this.y += this.vy * speed / height;
                const life = Math.abs(2 * this.y - 1);
                const edgeOffset = 150 * effectScale / height;
                if (life <= 0.05 || this.y < -edgeOffset || this.y > 1 + edgeOffset) {
                    if (frameStep > 0) this.reset();
                    return;
                }

                const spread = (sound.bass * 0.04 + sound.pulse * 0.12) * depth * aspectScale;
                const x = (this.x + (this.x - 0.5) * spread) * width;
                const y = (this.y + (this.y - 0.5) * spread) * height;
                const brightness = 1 + (sound.mid * 0.28 + sound.treble * 0.6) * depth;
                const size = this.size * effectScale;
                const bloom = size * (this.near ? 10 : 15) * config.PARTICLE_SIZE_MULT;
                const radius = bloom * (1 + (sound.mid * 0.32 + sound.pulse * 0.2) * depth);
                const opacity = (this.near ? 0.9 : 0.25) * config.PARTICLE_OPACITY_MULT;

                ctx.globalAlpha = Math.min(1, life * opacity * fade * brightness);
                if (radius > 0) {
                    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
                    gradient.addColorStop(0, coreColor);
                    gradient.addColorStop(0.3, glowColor);
                    gradient.addColorStop(1, "transparent");
                    ctx.fillStyle = gradient;
                    ctx.beginPath();
                    ctx.arc(x, y, radius, 0, Math.PI * 2);
                    ctx.fill();
                }
                if (this.near) {
                    ctx.fillStyle = "#fff";
                    ctx.beginPath();
                    ctx.arc(x, y, size * (1 + sound.treble * 0.18), 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        function moveWithViewport() {
            if (viewport) canvas.style.transform = `translate(${viewport.offsetLeft}px, ${viewport.offsetTop}px)`;
        }

        function resize() {
            const visibleWidth = viewport?.width ?? document.documentElement.clientWidth;
            const visibleHeight = viewport?.height ?? document.documentElement.clientHeight;
            if (!visibleWidth || !visibleHeight) return;
            width = visibleWidth;
            height = visibleHeight;
            canvas.style.width = width + "px";
            canvas.style.height = height + "px";
            moveWithViewport();

            const { densityX, densityY } = resizeCanvasBuffer(canvas, width, height);
            ctx.setTransform(densityX, 0, 0, densityY, 0, 0);

            // 尺寸以可见画面的短边为基准，窄长画面再收敛光晕范围。
            aspectScale = Math.sqrt(Math.min(1, width / height));
            effectScale = Math.min(1, Math.min(width, height) * aspectScale / 900);
            const populationScale = Math.min(1.4, Math.sqrt(width * height / (1440 * 900)));
            const sparkCount = Math.max(1, Math.round(50 * populationScale));
            const nebulaCount = Math.max(1, Math.round(25 * populationScale));
            if (sparks.length > sparkCount) sparks.length = sparkCount;
            if (nebulae.length > nebulaCount) nebulae.length = nebulaCount;
            while (sparks.length < sparkCount) sparks.push(new Particle(true));
            while (nebulae.length < nebulaCount) nebulae.push(new Particle(false));
        }

        watchCanvasDensity(resize);
        viewport?.addEventListener("scroll", moveWithViewport);
        resize();

        return {
            render(sound, themeColor, fade, deltaTime) {
                if (!width) return;
                ctx.clearRect(0, 0, width, height);
                if (fade <= 0) return;
                const frameStep = reduceMotion.matches ? 0 : effectScale * Math.min(deltaTime, 50) / (1000 / 60);
                const coreColor = colorWithAlpha(themeColor, 0.7);
                const glowColor = colorWithAlpha(themeColor, 0.2);
                for (const particle of sparks) particle.draw(sound, fade, frameStep, coreColor, glowColor);
                for (const particle of nebulae) particle.draw(sound, fade, frameStep, coreColor, glowColor);
                ctx.globalAlpha = 1;
            },
        };
    }

    function watchRadarCanvas(canvas, ctx, frame, footer, size, onResize) {
        const chart = frame.parentElement;
        const layout = chart.parentElement;

        function resize() {
            const canvasRect = canvas.getBoundingClientRect();
            const chartRect = chart.getBoundingClientRect();
            const frameRect = frame.getBoundingClientRect();
            if (!canvasRect.width || !canvasRect.height || !frameRect.width) return;

            const isStacked = getComputedStyle(layout).flexDirection === "column";
            const scale = frameRect.width / size;
            const { densityX, densityY } = resizeCanvasBuffer(canvas, canvasRect.width, canvasRect.height, 1 / scale);
            const pixelScale = scale * densityX;
            ctx.setTransform(
                pixelScale, 0, 0, scale * densityY,
                (frameRect.left - canvasRect.left) * densityX,
                (frameRect.top - canvasRect.top) * densityY
            );

            const centerX = frameRect.left + frameRect.width / 2;
            const centerY = frameRect.top + frameRect.height / 2;
            const footerRect = footer.getBoundingClientRect();
            const chartBounds = {
                left: isStacked ? chartRect.left : canvasRect.left,
                right: isStacked ? chartRect.right : canvasRect.right,
                top: Math.max(canvasRect.top, chartRect.top),
                bottom: isStacked ? chartRect.bottom : footerRect.height ? footerRect.top : canvasRect.bottom,
            };

            function roomWithin(rect, padding) {
                return {
                    left: Math.max(0, (centerX - rect.left - padding) / scale),
                    right: Math.max(0, (rect.right - centerX - padding) / scale),
                    top: Math.max(0, (centerY - rect.top - padding) / scale),
                    bottom: Math.max(0, (rect.bottom - centerY - padding) / scale),
                };
            }

            const stackedLabelSpace = Math.min(chartRect.height * 0.23, 140 * scale);
            const stackedRadius = Math.min(chartRect.width * 0.34, chartRect.height / 2 - stackedLabelSpace);
            onResize({
                pixelScale,
                preferredRadiusLimit: isStacked ? stackedRadius / scale : Infinity,
                // 网格按雷达区域安放，超出外圈的顶点可以使用整页画布。
                gridRoom: roomWithin(chartBounds, isStacked ? 18 : 16),
                plotRoom: roomWithin(canvasRect, 8),
                labelBounds: {
                    left: (chartBounds.left + 8 - frameRect.left) / scale,
                    right: (chartBounds.right - 8 - frameRect.left) / scale,
                    top: (chartBounds.top + 8 - frameRect.top) / scale,
                    bottom: (chartBounds.bottom - 8 - frameRect.top) / scale,
                    containHorizontally: isStacked,
                    unitColor: getComputedStyle(canvas).getPropertyValue("--metric-unit-color").trim(),
                },
            });
        }

        const observer = new ResizeObserver(resize);
        observer.observe(canvas);
        observer.observe(layout);
        observer.observe(chart);
        // 资料出现或内容换行时可能移动雷达中心，图表的宽高有时保持不变。
        observer.observe(layout.querySelector(".right-panel"));
        observer.observe(frame);
        observer.observe(footer);
        watchCanvasDensity(resize);
        resize();
    }

    function radiusAlongAxis(room, x, y) {
        const horizontalRoom = Math.abs(x) > 1e-8
            ? (x < 0 ? room.left : room.right) / Math.abs(x) : Infinity;
        const verticalRoom = Math.abs(y) > 1e-8
            ? (y < 0 ? room.top : room.bottom) / Math.abs(y) : Infinity;
        return Math.min(horizontalRoom, verticalRoom);
    }

    function fitRadarGeometry(config, scores, preferredRadius, plotRoom, gridRoom = plotRoom) {
        let gridRadius = preferredRadius;
        let dataRadius = preferredRadius;
        const step = 2 * Math.PI / config.VERTEX_COUNT;
        const axes = scores.map((score, index) => {
            const angle = -Math.PI / 2 + index * step;
            const x = Math.cos(angle);
            const y = Math.sin(angle);
            const min = config.MIN_SCORES[index];
            const span = config.BASE_MAX_SCORES[index] - min;
            const ratio = Math.min(Number.MAX_VALUE, Math.max(0, (score - min) / span));

            gridRadius = Math.min(gridRadius, radiusAlongAxis(gridRoom, x, y));
            dataRadius = Math.min(dataRadius, radiusAlongAxis(plotRoom, x, y) / Math.max(1, ratio));
            return { x, y, ratio };
        });
        // 数据、网格与参考线仍共用一个半径，保持各轴的原始线性比例。
        return { axes, radius: Math.min(gridRadius, dataRadius), labelRadius: gridRadius };
    }

    function drawRankBadge(ctx, rank, x, y, size, bounds, pixelScale, opacity, scale, burst) {
        const style = rankStyles[rank - 1];
        if (!style || opacity <= 0.01) return;

        ctx.save();
        ctx.font = "bold " + size + 'px "Orbitron", sans-serif';
        const width = ctx.measureText(style.text).width * scale;
        const left = ctx.textAlign === "left" ? x : ctx.textAlign === "right" ? x - width : x - width / 2;
        const fitLeft = Math.min(Math.max(left, bounds.left), Math.max(bounds.left, bounds.right - width));
        const center = fitLeft - left + x;
        ctx.translate(center, y);
        ctx.scale(scale, scale);
        ctx.globalAlpha *= opacity;
        ctx.fillStyle = style.color;
        ctx.shadowColor = style.color;
        ctx.shadowBlur = (19 + (4 - rank) * 4 + (burst > 0 ? (1 - burst) * 15 : 0)) * pixelScale;
        ctx.fillText(style.text, 0, 0);

        if (burst > 0 && burst < 1) {
            const centerOffset = (fitLeft + width / 2 - center) / scale;
            const originalAlpha = ctx.globalAlpha;
            ctx.shadowBlur = 10 * pixelScale;
            for (let index = 0; index < 6; index++) {
                const direction = index % 2 === 0 ? -1 : 1;
                const distance = width / (2 * scale) + 4 + burst * (14 + index * 3);
                const lift = ((index % 3) - 1) * (4 + burst * 6);
                const particleSize = (2.6 - (index % 3) * 0.4) * (1 - burst * 0.6);
                ctx.globalAlpha = originalAlpha * (1 - burst) * 0.86;
                ctx.beginPath();
                ctx.arc(centerOffset + direction * distance, lift, particleSize, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    }

    function drawAxisLabel(ctx, config, label) {
        const { align, highlight, themeColor, name, score, rankMotion, axisIndex, bounds, pixelScale } = label;
        const stacked = config.SHOW_SCORE_UNDER_NAME;
        const offset = stacked ? 18 + highlight * 5 : 0;
        const nameSize = config.LABEL_FONT_SIZE + highlight * 12;
        const scoreSize = config.SCORE_FONT_SIZE + highlight * 12;
        const rankSize = Math.round(config.LABEL_FONT_SIZE * 1.1);
        const rankOffset = offset + (nameSize + rankSize) / 2 + 6;
        // 给上浮的徽标和光晕预留空间。
        const above = config.SHOW_AXIS_RANKS === false ? offset + nameSize / 2 : rankOffset + rankSize / 2 + 11;
        const below = offset + (stacked ? scoreSize : nameSize) / 2;
        const y = Math.min(Math.max(label.y, bounds.top + above), bounds.bottom - below);

        ctx.save();
        ctx.textBaseline = "middle";
        ctx.textAlign = align;
        const nameFont = "bold " + nameSize + 'px "Orbitron", "HarmonyOS Sans SC", sans-serif';
        const scoreFont = "normal " + scoreSize + 'px "Orbitron", sans-serif';
        const unit = config.DIM_UNITS[axisIndex];
        const unitSize = Math.round(nameSize * 0.64);
        const unitFont = unitSize + 'px "HarmonyOS Sans SC", sans-serif';
        const primaryText = stacked || unit ? name : name + " " + score;
        const unitGap = unit ? nameSize * 0.19 : 0;
        const scoreGap = !stacked && unit ? nameSize * 0.34 : 0;

        ctx.font = nameFont;
        const nameWidth = ctx.measureText(primaryText).width;
        ctx.font = unitFont;
        const unitWidth = unit ? ctx.measureText(unit).width : 0;
        ctx.font = stacked ? scoreFont : nameFont;
        const scoreWidth = stacked || unit ? ctx.measureText(score).width : 0;
        const labelWidth = nameWidth + unitGap + unitWidth;
        const rowWidth = stacked ? labelWidth : labelWidth + scoreGap + scoreWidth;
        const contentWidth = stacked ? Math.max(rowWidth, scoreWidth) : rowWidth;
        const anchor = align === "left" ? 0 : align === "right" ? 1 : 0.5;
        let x = label.x;
        let textScale = 1;
        if (bounds.containHorizontally && contentWidth > 0) {
            textScale = Math.min(1, Math.max(1, bounds.right - bounds.left) / contentWidth);
            const width = contentWidth * textScale;
            x = Math.max(bounds.left + width * anchor, Math.min(x, bounds.right - width * (1 - anchor)));
        }

        if (rankMotion && config.SHOW_AXIS_RANKS !== false) {
            const rankY = y - rankOffset;
            const exit = rankMotion.exit;
            const enter = 1 - (1 - rankMotion.enter) ** 3;
            drawRankBadge(ctx, rankMotion.exiting[axisIndex], x, rankY - exit * 11,
                rankSize, bounds, pixelScale, (1 - exit) * rankMotion.outgoingOpacity, 1 - exit * 0.17,
                rankMotion.sparks ? exit : 0);
            drawRankBadge(ctx, rankMotion.entering[axisIndex], x, rankY + (1 - enter) * 6,
                rankSize, bounds, pixelScale, enter, 0.76 + enter * 0.24,
                rankMotion.sparks ? rankMotion.enter : 0);
        }

        ctx.fillStyle = "#fff";
        if (highlight > 0.01) {
            ctx.shadowColor = themeColor;
            ctx.shadowBlur = (15 + highlight * 15) * pixelScale;
        }
        ctx.translate(x, y);
        ctx.scale(textScale, 1);
        ctx.textAlign = "left";
        ctx.font = nameFont;
        const rowLeft = -rowWidth * anchor;
        ctx.fillText(primaryText, rowLeft, -offset);
        if (stacked) {
            ctx.font = scoreFont;
            ctx.fillText(score, -scoreWidth * anchor, offset);
        } else if (unit) {
            ctx.fillText(score, rowLeft + labelWidth + scoreGap, 0);
        }
        if (unit) {
            ctx.font = unitFont;
            ctx.fillStyle = bounds.unitColor;
            ctx.shadowBlur = 0;
            ctx.fillText(unit, rowLeft + nameWidth + unitGap, -offset + (nameSize - unitSize) * 0.45);
        }
        ctx.restore();
    }

    return {
        prepare, buildTimeline, preloadVisualAssets, createBandPanel, bindPlaybackGestures, bindTimeline, createAxisRankTransition,
        traceRing, drawReferenceOutline, watchRadarCanvas, fitRadarGeometry, drawAxisLabel, createParticleField,
    };
})();
