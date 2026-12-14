// 与播放器共享媒体时间。时间点为 30 fps 参考片中各镜头的首帧。
const RockRadarOpening = (() => {
    "use strict";

    const frames = [0, 115, 229, 458, 472, 487, 501, 515];
    const times = frames.map(frame => frame * 1000 / 30);
    const counts = ["3", "2", "1", "GO"];
    const end = times.at(-1);
    const clamp = value => Math.max(0, Math.min(1, value));

    function append(parent, tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text != null) node.textContent = text;
        parent.append(node);
        return node;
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
        append(title, "h1", "band-heading band-name", config.OPENING_TITLE || document.title);
        const summary = append(title, "div", "opening-summary");
        append(summary, "b", "", count);
        append(summary, "span", "", details.length ? "位主播" : "个条目");
        append(summary, "i", "").setAttribute("aria-hidden", "true");
        append(summary, "b", "", names.length);
        append(summary, "span", "", "个维度");
        if (config.OPENING_SOURCE) append(title, "p", "", config.OPENING_SOURCE);

        function sheet(heading) {
            const page = append(layer, "section", "opening-sheet");
            append(page, "h2", "band-heading band-name", heading);
            return page;
        }
        const metrics = sheet(details.length ? "主播明细" : "维度说明");
        const list = append(metrics, "dl", "opening-metrics");
        function metric(label, note) {
            const item = append(list, "div", "band-detail");
            append(item, "dt", "", label);
            append(item, "dd", "", note);
        }
        if (details.length) {
            if (rank) metric("总流水排名", "从低到高出场，#1 最高");
            for (const item of details) metric(item.label, item.note || item.unit);
        } else {
            names.forEach((name, index) => metric(name, notes[index] || config.DIM_UNITS[index]));
        }

        const reference = sheet(references ? "各轴参考值" : "各轴外圈值");
        const axes = append(reference, "dl", "opening-axes");
        const formatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
        names.forEach((name, i) => {
            const row = append(axes, "div", "band-detail");
            append(row, "dt", "", name);
            const value = append(row, "dd", "");
            const number = (references ?? config.BASE_MAX_SCORES)[i];
            const pct = config.USE_PERCENTAGE?.[i];
            append(value, "b", "band-detail-value", formatter.format(number * (pct ? 100 : 1)));
            append(value, "span", "band-detail-unit", pct ? "%" : config.DIM_UNITS[i]);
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
        for (const rows of [list, axes]) {
            Array.from(rows.children).forEach((row, i) => row.style.setProperty("--order", i));
        }
        return [title, metrics, reference];
    }

    function create(config, count) {
        const reduced = matchMedia("(prefers-reduced-motion: reduce)");
        const layer = append(document.body, "div", "radar-opening");
        layer.hidden = true;
        const pages = buildPages(layer, config, count);
        const timer = append(layer, "section", "opening-count");
        const number = append(timer, "b", "band-heading band-rank");
        const color = getComputedStyle(document.documentElement).getPropertyValue("--theme-color").trim();
        let offset = 0;
        let lastScene = -1;
        const labels = [...pages.map(page => page.querySelector("h1,h2").textContent), ...counts.map(n => "倒计时 " + n)];

        function sceneAt(time) {
            return Math.min(labels.length - 1, times.findLastIndex(start => start <= Math.max(0, time - offset)));
        }

        // 片头只绘制文字。背景与正片共用同一组粒子，返回值为落拍瞬间的扩散强度。
        function render(time, start) {
            if (time >= start) {
                if (!layer.hidden) {
                    layer.hidden = true;
                    document.body.classList.remove("show-opening");
                }
                return 0;
            }
            if (layer.hidden) {
                layer.hidden = false;
                document.body.classList.add("show-opening");
            }
            const scene = sceneAt(time);
            const countdown = scene >= pages.length;
            const active = countdown ? timer : pages[scene];
            if (scene !== lastScene) {
                lastScene = scene;
                pages.forEach(page => { page.hidden = page !== active; });
                timer.hidden = !countdown;
                if (countdown) number.textContent = counts[scene - pages.length];
                layer.dataset.scene = ["cover", "metrics", "reference"][scene] ?? "countdown";
            }
            const age = Math.max(0, time - offset - times[scene]);
            const remaining = times[scene + 1] - times[scene] - age;
            // 以媒体时间定位原有的 nameEntrance / descEntrance，暂停、拖动和重播不靠定时器。
            const exit = reduced.matches ? 0 : clamp(1 - remaining / (countdown ? 112 : 340)) ** 2;
            active.style.setProperty("--age", -(age + (countdown ? 32 : 20)) + "ms");
            active.style.opacity = 1 - exit;
            active.style.transform = "scale(" + (1 - exit * 0.2) + ")";
            return countdown && !reduced.matches ? 0.85 * Math.exp(-age / 118) : 0;
        }

        return {
            color, render,
            get duration() { return end + offset; },
            setSoundtrack(firstDuration) {
                // 与参考片逐毫秒比对，261.48 秒的本地 MP3 比视频声轨晚 23 ms。
                const next = Math.abs(firstDuration - 261.48) < 0.06 ? 23 : 0;
                if (offset === next) return false;
                offset = next;
                return true;
            },
            preview(time) {
                return { name: labels[sceneAt(time)], color, revenueRank: null };
            },
        };
    }

    return { create };
})();
