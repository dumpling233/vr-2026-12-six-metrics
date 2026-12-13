// 与播放器共享媒体时间。时间点为 30 fps 参考片中各镜头的首帧。
const RockRadarOpening = (() => {
    "use strict";

    const frames = [0, 115, 229, 458, 472, 487, 501, 515];
    const times = frames.map(frame => frame * 1000 / 30);
    const counts = ["03", "02", "01", "GO"];
    const end = times.at(-1);
    const clamp = value => Math.max(0, Math.min(1, value));

    function append(parent, tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text != null) node.textContent = text;
        parent.append(node);
        return node;
    }

    // 固定的星图几何只生成一次。刻度与内圈的亮弧分别绕相同的圆心旋转。
    function astrolabe() {
        let ticks = "";
        let points = "";
        for (let i = 0; i < 144; i++) {
            ticks += '<path transform="rotate(' + i * 2.5 + ')" d="M0 -444v' + (i % 6 ? 7 : 18) + '"/>';
        }
        for (let i = 0; i < 12; i++) {
            points += '<g transform="rotate(' + i * 30 + ')">' +
                '<path d="M0 -331V-409M-21 -457L0 -493 21 -457 0 -421Z M-7 -406L0 -418 7 -406 0 -394Z"/>' +
                '<use href="#rr-star" transform="translate(0,-457) scale(17)"/>' +
                '<use href="#rr-star" transform="rotate(15) translate(0,-386) scale(6)"/></g>';
        }
        return '<svg viewBox="-500 -500 1000 1000" fill="none" stroke="currentColor" aria-hidden="true">' +
            '<defs><path id="rr-star" fill="currentColor" stroke="none" d="M0 -1Q.13 -.13 1 0Q.13 .13 0 1Q-.13 .13 -1 0Q-.13 -.13 0 -1Z"/></defs>' +
            '<g class="orb-wheel"><g opacity=".37"><circle r="482"/><circle r="460"/><circle r="444"/>' +
            '<circle r="423"/><circle r="399"/><circle r="390"/>' + ticks + '</g>' +
            '<g opacity=".24"><path d="M0 -457L396 229H-396Z M0 457L396 -229H-396Z"/>' +
            '<path transform="rotate(30)" d="M0 -457L396 229H-396Z M0 457L396 -229H-396Z"/></g>' +
            '<g opacity=".78">' + points + '</g></g>' +
            '<circle r="312" stroke-width="2" opacity=".55" pathLength="360" stroke-dasharray="81 9" transform="rotate(-46)"/>' +
            '<circle class="orb-arcs" r="312" stroke-width="5" pathLength="360" stroke-dasharray="81 9" transform="rotate(-46)"/>' +
            '<g transform="translate(0 197)"><path d="M-153 0H-16M16 0H153"/><use href="#rr-star" transform="scale(13)"/></g></svg>';
    }

    function stars(container) {
        // 确定的星位使暂停、回放、拖动都能还原同一幅画面。
        let seed = 1543;
        function random() {
            seed = seed * 16807 % 2147483647;
            return seed / 2147483647;
        }
        let field = "";
        for (let i = 0; i < 215; i++) {
            const x = random() * 1600;
            const y = random() * 850;
            const size = random() ** 4;
            field += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' +
                (0.6 + size * 1.6).toFixed(1) + '" opacity="' + (0.19 + size * 0.61).toFixed(2) + '"/>';
        }
        container.innerHTML = '<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" fill="#e4edff">' + field + '</svg>';
        for (let i = 0; i < 18; i++) {
            const star = append(container, "i", "");
            star.style.cssText = "left:" + (random() * 98) + "%;top:" + (random() * 92) + "%;width:" +
                (0.7 + random() * 1.65) + "vmin";
        }
    }

    function buildPages(layer, config, count) {
        const names = config.DIM_NAMES;
        const details = config.DETAIL_METRICS.filter(metric => metric.key !== "fansCount");
        const notes = config.AXIS_NOTES ?? [];
        const references = config.REFERENCE_VALUES;
        const smooth = config.REFERENCE_METHOD === "smooth";
        const rank = config.SORT_BY_TOTAL_REVENUE && config.SHOW_REVENUE_RANK;
        const title = append(layer, "section", "opening-cover");
        append(title, "div", "opening-kicker", config.OPENING_EDITION || "ROCK  RADAR");
        append(title, "h1", "", config.OPENING_TITLE || document.title);
        const summary = append(title, "div", "opening-summary");
        append(summary, "b", "", count);
        append(summary, "span", "", details.length ? "位主播" : "个条目");
        append(summary, "i", "");
        append(summary, "b", "", names.length);
        append(summary, "span", "", "个维度");
        if (config.OPENING_SOURCE) append(title, "p", "", config.OPENING_SOURCE);

        function sheet(eyebrow, heading) {
            const page = append(layer, "section", "opening-sheet");
            append(page, "div", "opening-kicker", eyebrow);
            append(page, "h2", "", heading);
            return page;
        }
        const metrics = sheet(details.length ? "STREAMER DATA" : "DIMENSIONS", details.length ? "主播明细" : "维度说明");
        const list = append(metrics, "dl", "opening-metrics");
        function metric(label, note) {
            const item = append(list, "div", "");
            append(item, "dt", "", label);
            append(item, "dd", "", note);
        }
        if (details.length) {
            if (rank) metric("总流水排名", "从低到高出场，#1 最高");
            for (const item of details) metric(item.label, item.note || item.unit);
        } else {
            names.forEach((name, index) => metric(name, notes[index] || config.DIM_UNITS[index]));
        }

        const reference = sheet("RADAR  GUIDE", references ? "各轴参考值" : "各轴外圈值");
        const axes = append(reference, "dl", "opening-axes");
        const formatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
        names.forEach((name, i) => {
            const row = append(axes, "div", "");
            append(row, "dt", "", name);
            const value = append(row, "dd", "");
            const number = (references ?? config.BASE_MAX_SCORES)[i];
            const pct = config.USE_PERCENTAGE?.[i];
            append(value, "b", "", formatter.format(number * (pct ? 100 : 1)));
            append(value, "span", "", pct ? "%" : config.DIM_UNITS[i]);
            if (details.length && notes[i]) append(row, "dd", "axis-note", notes[i]);
        });
        const explanation = append(reference, "div", "opening-method");
        if (references) {
            const position = formatter.format(config.REFERENCE_POSITION * 100) + "%";
            const line = config.SHOW_REFERENCE_OUTLINE ? "虚线" : "参考值";
            append(explanation, "strong", "", (smooth ? "平滑降权均值" : "预设参考值") + "  ·  " + line + "位于每轴的 " + position);
            if (smooth) {
                append(explanation, "p", "", "每轴每人计一次，偏离越远，权重越低。正负加权偏差相抵的点就是参考值。");
                const formula = append(explanation, "p", "opening-formula");
                const weight = append(formula, "span", "", "权重 = [1 + (偏差 ÷ S)²]");
                append(weight, "sup", "", "−1/4");
                append(formula, "span", "", "S = 1.345 × 1.4826 × 中位绝对偏差");
            } else {
                append(explanation, "p", "", "外圈值 = 下限 +（参考值 − 下限）÷ " + position);
                append(explanation, "p", "", "各轴按原始指标线性换算，超出外圈的顶点继续向外延伸。");
            }
        } else {
            append(explanation, "p", "", "以各轴下限为中心，按预设外圈值线性换算。");
        }
        return [title, metrics, reference];
    }

    function create(config, count) {
        const reduced = matchMedia("(prefers-reduced-motion: reduce)");
        const layer = append(document.body, "div", "radar-opening");
        layer.hidden = true;
        const sky = append(layer, "div", "opening-sky");
        const field = append(layer, "div", "opening-stars");
        field.setAttribute("aria-hidden", "true");
        stars(field);
        const dial = append(layer, "div", "opening-dial");
        dial.innerHTML = astrolabe();
        const wheel = dial.querySelector(".orb-wheel");
        const arcs = dial.querySelector(".orb-arcs");
        const pages = buildPages(layer, config, count);
        const timer = append(dial, "div", "opening-count");
        append(timer, "span", "", "THE COUNTDOWN");
        const number = append(timer, "b", "");
        const sweep = append(layer, "div", "opening-sweep");
        const flash = append(document.body, "div", "opening-flare");
        flash.hidden = true;
        flash.setAttribute("aria-hidden", "true");
        let offset = 0;
        let lastScene = -1;
        let lastTime;
        let lastMotion;
        const labels = [...pages.map(page => page.querySelector("h1,h2").textContent), ...counts.map(n => "倒计时 " + n)];

        function sceneAt(time) {
            return times.findLastIndex(start => start <= Math.max(0, time - offset));
        }

        function render(time, start, particleOpacity, sound) {
            if (time >= start) {
                if (!layer.hidden) {
                    layer.hidden = true;
                    document.body.classList.remove("show-opening");
                    lastTime = undefined;
                }
                const fade = start && !reduced.matches ? clamp(1 - (time - start) / 325) : 0;
                flash.hidden = !fade;
                if (fade) {
                    flash.style.opacity = fade;
                    flash.style.transform = "translate(-50%,-50%) scale(" + (0.32 + fade) + ")";
                }
                return;
            }

            if (layer.hidden) {
                layer.hidden = false;
                flash.hidden = true;
                document.body.classList.add("show-opening");
            }
            field.style.opacity = particleOpacity * (reduced.matches ? 0.68 : 1);
            const motion = !reduced.matches;
            const t = Math.max(0, time - offset);
            if (lastTime === t && motion === lastMotion) return;
            lastTime = t;
            lastMotion = motion;
            const scene = Math.min(labels.length - 1, sceneAt(time));
            const countdown = scene >= 3;
            if (scene !== lastScene) {
                lastScene = scene;
                pages.forEach((page, i) => { page.hidden = i !== scene; });
                layer.dataset.scene = ["cover", "metrics", "reference"][scene] ?? "countdown";
                timer.hidden = !countdown;
                // 右、下、左、上依次点亮，每段间隔 9°。
                arcs.style.strokeDasharray = "81 9 ".repeat(Math.max(0, scene - 2)) + "0 360";
                if (countdown) number.textContent = counts[scene - 3];
                dial.classList.toggle("is-go", scene === 6);
            }
            const age = t - times[scene];
            const entrance = motion ? 1 - (1 - clamp(age / 370)) ** 3 : 1;
            if (!countdown) {
                const page = pages[scene];
                page.style.opacity = 0.4 + 0.6 * entrance;
                page.style.transform = "translateY(" + ((1 - entrance) * 1.8) + "vmin)";
            } else {
                number.style.transform = "scale(" + (1 + (1 - entrance) * 0.12) + ")";
            }
            wheel.setAttribute("transform", "rotate(" + (motion ? (t - end) * 0.0028 : 0) + ")");
            sky.style.transform = "scale(" + (motion ? 1 + 0.035 * t / end : 1) + ")";
            field.style.transform = "translateY(" + (motion ? -t / 4300 : 0) + "vmin)";
            dial.style.setProperty("--light", motion ? Math.min(1, sound.pulse) : 0);
            const remaining = times[countdown ? 7 : scene + 1] - t;
            sweep.hidden = !motion || remaining > 190;
            if (!sweep.hidden) sweep.style.left = (110 - 130 * remaining / 190) + "%";
        }

        return {
            render,
            get duration() { return end + offset; },
            setSoundtrack(firstDuration) {
                // 与参考片逐毫秒比对，261.48 秒的本地 MP3 比视频声轨晚 23 ms。
                const next = Math.abs(firstDuration - 261.48) < 0.06 ? 23 : 0;
                if (offset === next) return false;
                offset = next;
                return true;
            },
            preview(time) {
                return { name: labels[sceneAt(time)], color: "#efd09b", revenueRank: null };
            },
        };
    }

    return { create };
})();
