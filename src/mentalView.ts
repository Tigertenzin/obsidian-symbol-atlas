import { ItemView, TFile, ViewStateResult, WorkspaceLeaf, normalizePath, setIcon } from "obsidian";
import type SymbolAtlasPlugin from "../main";
import {
    MentalStats,
    MoodDay,
    MoodValue,
    average,
    formatPoints,
    logged,
    monthlyAverages,
    moodIconPath,
    moodLookup,
    recentVibe,
    weekdayAverages,
    withinDays,
} from "./mental";
import { MONTH_NAMES, WEEKDAYS, dateFromDayNumber, dayNumber, formatShortDate, localToday, weekdayIndex } from "./stats";
import { openNote, paneFor, settingsLink } from "./viewUtils";

export const VIEW_TYPE_SYMBOL_MENTAL = "symbol-atlas-mental";

// 0 = everything.
const RANGES: [number, string][] = [
    [30, "30 days"],
    [90, "90 days"],
    [365, "1 year"],
    [0, "All"],
];
// Past this many days the graph shows a rolling average over faint daily
// dots: a week's for up to a year, a month's for everything.
const SMOOTH_AFTER = 90;
// Entries further apart than this aren't joined by the line.
const MAX_GAP_DAYS = 7;

interface MentalState {
    range?: number;
    mood?: string;
}

let clipIds = 0;

// The state of mind page: the daily score graph first, then which moods
// you log and how the score falls by month and weekday.
export class SymbolMentalView extends ItemView {
    plugin: SymbolAtlasPlugin;
    private range = 30;
    private focus = ""; // a mood to mark on the graph
    private pageEl: HTMLElement;
    private lastWidth = 0;
    private iconCache = new Map<string, string | null>();

    constructor(leaf: WorkspaceLeaf, plugin: SymbolAtlasPlugin) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType(): string {
        return VIEW_TYPE_SYMBOL_MENTAL;
    }

    getDisplayText(): string {
        return "Mental";
    }

    getIcon(): string {
        return "brain";
    }

    getState(): Record<string, unknown> {
        const state: MentalState = { range: this.range, mood: this.focus };
        return { ...super.getState(), ...state };
    }

    async setState(state: unknown, result: ViewStateResult): Promise<void> {
        const s = (state ?? {}) as MentalState;
        if (typeof s.range === "number" && RANGES.some(([r]) => r === s.range)) this.range = s.range;
        if (typeof s.mood === "string") this.focus = s.mood;
        await super.setState(state, result);
        this.refresh();
    }

    async onOpen() {
        const root = this.contentEl;
        root.empty();
        root.addClass("symbol-atlas-stats-page", "symbol-atlas-mental-page");
        this.pageEl = root.createDiv({ cls: "symbol-atlas-mental" });
        this.refresh();
    }

    async onClose() {
        this.contentEl.empty();
    }

    // The graphs are drawn to the page's width.
    onResize() {
        const w = this.chartWidth();
        if (Math.abs(w - this.lastWidth) > 4) this.refresh();
    }

    private chartWidth(): number {
        return Math.max(260, (this.pageEl?.clientWidth ?? 600) - 34);
    }

    refresh() {
        if (!this.pageEl) return;
        this.iconCache.clear();
        const el = this.pageEl;
        const scroll = this.contentEl.scrollTop;
        el.empty();
        this.lastWidth = this.chartWidth();
        const { settings, index } = this.plugin;

        const header = el.createDiv({ cls: "symbol-atlas-page-header" });
        header.createEl("h2", { text: "Mental" });
        const status = header.createDiv({ cls: "symbol-atlas-status symbol-atlas-meta" });
        const nav = (icon: string, tip: string, onClick: () => void) => {
            const b = status.createDiv({ cls: "clickable-icon", attr: { "aria-label": tip } });
            setIcon(b, icon);
            b.addEventListener("click", onClick);
        };
        nav("bar-chart-3", "Open stats", () => this.plugin.openStatsPage());
        nav("telescope", "Open symbol explorer", () => this.plugin.openExplorer());
        if (settings.peopleEnabled) nav("users", "Open people", () => this.plugin.openPeople());
        nav("settings", "Mental settings", () => this.plugin.openSettings("mental"));

        if (!settings.mentalEnabled) {
            const p = el.createDiv({ cls: "symbol-atlas-empty" });
            p.appendText("The Mental page is turned off. ");
            settingsLink(this.plugin, p, "Turn it on in settings.", "mental");
            this.contentEl.scrollTop = scroll;
            return;
        }
        if (!index.ready) {
            el.createDiv({ cls: "symbol-atlas-empty", text: "Indexing notes…" });
            return;
        }

        const stats = this.plugin.getMental();
        const today = localToday();
        if (!stats.days.some(logged)) {
            const p = el.createDiv({ cls: "symbol-atlas-empty" });
            p.appendText(
                stats.days.length === 0
                    ? "No journal entries found. "
                    : `None of your ${stats.days.length.toLocaleString()} journal entries have a "${settings.moodProperty}" property yet. `
            );
            settingsLink(this.plugin, p, "Check the property name in settings.", "mental");
            this.contentEl.scrollTop = scroll;
            return;
        }

        this.renderTiles(el, stats, today);
        this.renderGraph(el, stats, today);

        const panels = el.createDiv({ cls: "symbol-atlas-panels symbol-atlas-mental-panels" });
        this.renderMoods(panels.createDiv({ cls: "symbol-atlas-panel is-wide" }), stats, today);
        this.renderMonths(panels.createDiv({ cls: "symbol-atlas-panel is-wide" }), stats);
        this.renderWeekdays(panels.createDiv({ cls: "symbol-atlas-panel" }), stats);
        this.renderValues(panels.createDiv({ cls: "symbol-atlas-panel" }));
        this.contentEl.scrollTop = scroll;
    }

    // ---------------------------------------------------------------------
    // Totals
    // ---------------------------------------------------------------------

    private renderTiles(el: HTMLElement, stats: MentalStats, today: string) {
        const tiles = el.createDiv({ cls: "symbol-atlas-tiles" });
        const tile = (value: string, label: string, tip: string) => {
            const t = tiles.createDiv({ cls: "symbol-atlas-tile", attr: { "aria-label": tip } });
            t.createDiv({ cls: "symbol-atlas-tile-value", text: value });
            t.createDiv({ cls: "symbol-atlas-tile-label", text: label });
        };
        const fmt = (v: number | null) => (v === null ? "–" : v.toFixed(1));
        tile(fmt(recentVibe(stats.days, today)), "general vibe", "Average score of the last 7 days that list a mood");
        tile(
            fmt(average(withinDays(stats.days, today, 30).filter(logged))),
            "last 30 days",
            "Average score of the last 30 days that list a mood"
        );
        const loggedDays = stats.days.filter(logged).length;
        tile(
            loggedDays.toLocaleString(),
            "days with a mood",
            `${loggedDays.toLocaleString()} of ${stats.days.length.toLocaleString()} journal entries list a mood`
        );
        let top = "";
        let topCount = 0;
        for (const [name, n] of stats.counts) if (n > topCount) [top, topCount] = [name, n];
        const t = tiles.createDiv({
            cls: "symbol-atlas-tile",
            attr: { "aria-label": `Logged ${topCount.toLocaleString()} times` },
        });
        const v = t.createDiv({ cls: "symbol-atlas-tile-value symbol-atlas-mood-tile" });
        this.moodIcon(v, top);
        v.createSpan({ text: top || "–" });
        t.createDiv({ cls: "symbol-atlas-tile-label", text: "most logged" });
    }

    // ---------------------------------------------------------------------
    // The state of mind graph
    // ---------------------------------------------------------------------

    private renderGraph(el: HTMLElement, stats: MentalStats, today: string) {
        const { settings } = this.plugin;
        const baseline = settings.moodBaseline;
        const panel = el.createDiv({ cls: "symbol-atlas-panel symbol-atlas-mood-graph" });
        const head = panel.createDiv({ cls: "symbol-atlas-mood-graph-head" });
        const title = head.createDiv();
        title.createDiv({ cls: "symbol-atlas-block-title", text: "State of mind" });
        const days = withinDays(stats.days, today, this.range);
        const avg = average(days.filter(logged));
        const sub = title.createDiv({ cls: "symbol-atlas-meta" });
        sub.setText(
            avg === null
                ? "No moods logged in this range."
                : `Average ${avg.toFixed(1)} over ${days.filter(logged).length} days with a mood · baseline ${baseline}`
        );
        const seg = head.createDiv({ cls: "symbol-atlas-segmented" });
        for (const [r, label] of RANGES) {
            const b = seg.createEl("button", { text: label });
            if (r === this.range) b.addClass("is-active");
            b.addEventListener("click", () => {
                this.range = r;
                this.app.workspace.requestSaveLayout();
                this.refresh();
            });
        }
        if (days.length === 0) {
            panel.createDiv({ cls: "symbol-atlas-meta", text: "No journal entries in this range." });
            return;
        }

        const end = dayNumber(today);
        const start = this.range > 0 ? end - this.range + 1 : dayNumber(days[0].date);
        const smooth = this.range === 0 || this.range > SMOOTH_AFTER;
        const lookup = moodLookup(settings.moodValues);

        // Y range: 0–10 around a baseline of 5, widened if a day goes past it.
        let lo = Math.min(baseline - 5, ...days.map((d) => d.score));
        let hi = Math.max(baseline + 5, ...days.map((d) => d.score));
        lo = Math.floor(lo);
        hi = Math.ceil(hi);

        const wrap = panel.createDiv({ cls: "symbol-atlas-mood-chart" });
        const W = Math.max(240, wrap.clientWidth || this.lastWidth);
        const H = 250;
        const STRIP = 64;
        const m = { l: 26, r: 8, t: 8, b: 22 };
        const plotH = H - m.t - m.b;
        const span = Math.max(1, end - start);
        const x = (date: string) => m.l + ((dayNumber(date) - start) / span) * (W - m.l - m.r);
        const xn = (n: number) => m.l + ((n - start) / span) * (W - m.l - m.r);
        const y = (v: number) => m.t + ((hi - v) / (hi - lo)) * plotH;

        const svg = wrap.createSvg("svg", {
            cls: "symbol-atlas-mood-svg",
            attr: { width: W, height: H + STRIP, viewBox: `0 0 ${W} ${H + STRIP}` },
        });

        // Grid and y labels.
        const grid = svg.createSvg("g", { cls: "sa-grid" });
        const step = plotH / (hi - lo) < 16 ? 2 : 1;
        for (let v = lo; v <= hi; v += step) {
            grid.createSvg("line", { attr: { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) } });
            svgText(grid, "text", { cls: "sa-axis", text: String(v), attr: { x: m.l - 6, y: y(v) + 4, "text-anchor": "end" } });
        }
        // X labels.
        for (const t of this.xTicks(start, end, W - m.l - m.r)) {
            const tx = xn(t.n);
            grid.createSvg("line", { cls: "sa-tick", attr: { x1: tx, x2: tx, y1: H - m.b, y2: H - m.b + 4 } });
            svgText(grid, "text", { cls: "sa-axis", text: t.label, attr: { x: tx, y: H - 6, "text-anchor": "middle" } });
        }

        // Runs of entries close enough together to join with a line.
        const avgDays = this.range === 0 ? 30 : 7;
        const series = smooth ? this.rollingAverage(days, avgDays) : days.map((d) => ({ date: d.date, v: d.score }));
        const runs: { date: string; v: number }[][] = [];
        for (const p of series) {
            const last = runs[runs.length - 1]?.at(-1);
            if (!last || dayNumber(p.date) - dayNumber(last.date) > Math.max(MAX_GAP_DAYS, smooth ? avgDays : 0)) runs.push([p]);
            else runs[runs.length - 1].push(p);
        }

        // Above the baseline is shaded green, below it red.
        const id = `sa-mood-clip-${++clipIds}`;
        const defs = svg.createSvg("defs");
        const clip = (suffix: string, y1: number, y2: number) => {
            const c = defs.createSvg("clipPath", { attr: { id: `${id}-${suffix}` } });
            c.createSvg("rect", { attr: { x: 0, y: y1, width: W, height: Math.max(0, y2 - y1) } });
        };
        clip("up", 0, y(baseline));
        clip("down", y(baseline), H);
        for (const run of runs) {
            const pts = run.map((p) => [x(p.date), y(p.v)] as [number, number]);
            const line = curve(pts);
            const area = `${line} L${pts[pts.length - 1][0]},${y(baseline)} L${pts[0][0]},${y(baseline)} Z`;
            svg.createSvg("path", { cls: ["sa-area", "is-up"], attr: { d: area, "clip-path": `url(#${id}-up)` } });
            svg.createSvg("path", { cls: ["sa-area", "is-down"], attr: { d: area, "clip-path": `url(#${id}-down)` } });
        }
        svg.createSvg("line", {
            cls: "sa-baseline",
            attr: { x1: m.l, x2: W - m.r, y1: y(baseline), y2: y(baseline) },
        });
        if (smooth) {
            for (const d of days) {
                svg.createSvg("circle", {
                    cls: logged(d) ? ["sa-dot", "is-faint"] : ["sa-dot", "is-faint", "is-empty"],
                    attr: { cx: x(d.date), cy: y(d.score), r: 1.6 },
                });
            }
        }
        for (const run of runs) {
            const pts = run.map((p) => [x(p.date), y(p.v)] as [number, number]);
            svg.createSvg("path", { cls: "sa-line", attr: { d: curve(pts) } });
        }
        if (!smooth) {
            const r = this.range <= 30 ? 3.5 : 2.5;
            for (const d of days) {
                svg.createSvg("circle", {
                    cls: logged(d) ? "sa-dot" : ["sa-dot", "is-empty"],
                    attr: { cx: x(d.date), cy: y(d.score), r },
                });
            }
        }
        // The focused mood's days.
        const focusKey = this.focus.trim().toLowerCase();
        if (focusKey) {
            for (const d of days) {
                if (!d.moods.some((mood) => mood.trim().toLowerCase() === focusKey)) continue;
                svg.createSvg("circle", { cls: "sa-focus", attr: { cx: x(d.date), cy: y(d.score), r: 5 } });
            }
        }

        // Positive and negative points per day, under the graph.
        const sTop = H + 6;
        const sMid = sTop + (STRIP - 10) / 2;
        const maxAbs = Math.max(2, ...days.map((d) => Math.max(d.positive, -d.negative)));
        const half = (STRIP - 10) / 2;
        const barW = Math.max(1, Math.min(10, ((W - m.l - m.r) / span) * 0.6));
        svg.createSvg("line", { cls: "sa-strip-axis", attr: { x1: m.l, x2: W - m.r, y1: sMid, y2: sMid } });
        svgText(svg, "text", { cls: "sa-axis", text: `+${maxAbs}`, attr: { x: m.l - 6, y: sTop + 8, "text-anchor": "end" } });
        svgText(svg, "text", { cls: "sa-axis", text: `−${maxAbs}`, attr: { x: m.l - 6, y: sTop + STRIP - 10, "text-anchor": "end" } });
        for (const d of days) {
            const cx = x(d.date) - barW / 2;
            if (d.positive > 0) {
                const h = (d.positive / maxAbs) * half;
                svg.createSvg("rect", { cls: ["sa-bar", "is-up"], attr: { x: cx, y: sMid - h, width: barW, height: h } });
            }
            if (d.negative < 0) {
                const h = (-d.negative / maxAbs) * half;
                svg.createSvg("rect", { cls: ["sa-bar", "is-down"], attr: { x: cx, y: sMid, width: barW, height: h } });
            }
        }

        // Hover: the nearest entry's details; click opens it.
        const cursor = svg.createSvg("line", { cls: "sa-cursor", attr: { y1: m.t, y2: H + STRIP - 4 } });
        const ring = svg.createSvg("circle", { cls: "sa-hover", attr: { r: 5 } });
        const tip = wrap.createDiv({ cls: "symbol-atlas-mood-tip" });
        const rolling = smooth ? new Map(series.map((p) => [p.date, p.v])) : null;
        const hide = () => {
            wrap.removeClass("is-hovering");
        };
        let current: MoodDay | null = null;
        const nearest = (evt: MouseEvent): MoodDay | null => {
            const rect = svg.getBoundingClientRect();
            const px = ((evt.clientX - rect.left) / rect.width) * W;
            if (px < m.l - 6 || px > W - m.r + 6) return null;
            let best: MoodDay | null = null;
            let bestDist = Infinity;
            for (const d of days) {
                const dist = Math.abs(x(d.date) - px);
                if (dist < bestDist) [best, bestDist] = [d, dist];
            }
            return bestDist <= Math.max(12, (W / span) * 3) ? best : null;
        };
        svg.addEventListener("mousemove", (evt) => {
            const d = nearest(evt);
            if (!d) return hide();
            wrap.addClass("is-hovering");
            const cx = x(d.date);
            cursor.setAttribute("x1", String(cx));
            cursor.setAttribute("x2", String(cx));
            ring.setAttribute("cx", String(cx));
            ring.setAttribute("cy", String(y(d.score)));
            if (d === current) return;
            current = d;
            this.fillTip(tip, d, lookup, today, rolling?.get(d.date), avgDays);
            const tw = tip.offsetWidth;
            const left = cx + 14 + tw > W ? cx - tw - 14 : cx + 14;
            tip.style.left = `${Math.max(0, left)}px`;
        });
        svg.addEventListener("mouseleave", () => {
            current = null;
            hide();
        });
        svg.addEventListener("click", (evt) => {
            const d = nearest(evt);
            if (d) openNote(this.app, d.path, undefined, paneFor(evt));
        });

        const foot = panel.createDiv({ cls: "symbol-atlas-meta symbol-atlas-mood-foot" });
        foot.setText(
            smooth
                ? `Line: ${avgDays}-day average of days with a mood. Dots: each day. Bars: positive and negative points. Click a day to open it.`
                : "Hollow dots are days with no mood logged (they sit at the baseline). Bars: positive and negative points. Click a day to open it."
        );
    }

    private fillTip(tip: HTMLElement, d: MoodDay, lookup: Map<string, MoodValue>, today: string, rolling?: number, avgDays = 7) {
        tip.empty();
        const head = tip.createDiv({ cls: "symbol-atlas-mood-tip-head" });
        head.createSpan({ text: `${WEEKDAYS[weekdayIndex(d.date)].slice(0, 3)}, ${formatShortDate(d.date, today)}` });
        head.createSpan({ cls: "symbol-atlas-mood-tip-score", text: String(d.score) });
        if (rolling !== undefined) tip.createDiv({ cls: "symbol-atlas-meta", text: `${avgDays}-day average ${rolling.toFixed(1)}` });
        if (d.moods.length === 0) {
            tip.createDiv({ cls: "symbol-atlas-meta", text: "No mood logged" });
            return;
        }
        for (const mood of d.moods) {
            const row = tip.createDiv({ cls: "symbol-atlas-mood-tip-row" });
            const known = lookup.get(mood.trim().toLowerCase());
            this.moodIcon(row, known?.name ?? mood);
            row.createSpan({ text: known?.name ?? mood });
            row.createSpan({
                cls: `symbol-atlas-mood-points ${pointsClass(known?.value ?? 0)}`,
                text: known ? formatPoints(known.value) : "?",
            });
        }
    }

    // Average of the days with a mood in the `window` days up to each such day.
    private rollingAverage(days: MoodDay[], window: number): { date: string; v: number }[] {
        const withMood = days.filter(logged);
        const out: { date: string; v: number }[] = [];
        let from = 0;
        let sum = 0;
        for (let i = 0; i < withMood.length; i++) {
            const n = dayNumber(withMood[i].date);
            sum += withMood[i].score;
            while (dayNumber(withMood[from].date) <= n - window) sum -= withMood[from++].score;
            out.push({ date: withMood[i].date, v: sum / (i - from + 1) });
        }
        return out;
    }

    private xTicks(start: number, end: number, width: number): { n: number; label: string }[] {
        const span = end - start;
        const ticks: { n: number; label: string }[] = [];
        const monthLabel = (date: string, withYear: boolean) => {
            const mo = MONTH_NAMES[Number(date.slice(5, 7)) - 1].slice(0, 3);
            return withYear ? `${mo} ’${date.slice(2, 4)}` : mo;
        };
        if (span <= 120) {
            const every = span <= 45 ? 7 : 14;
            for (let n = end; n >= start; n -= every) {
                ticks.unshift({ n, label: formatShortDate(dateFromDayNumber(n), dateFromDayNumber(end)) });
            }
        } else {
            // First of each month (or quarter/year when it's crowded).
            const months = span / 30.4;
            const room = width / 48;
            const every = months <= room ? 1 : months / 3 <= room ? 3 : months / 6 <= room ? 6 : 12;
            const first = dateFromDayNumber(start);
            let yy = Number(first.slice(0, 4));
            let mm = Number(first.slice(5, 7)); // the month after start
            for (;;) {
                if (mm > 12) [yy, mm] = [yy + 1, 1];
                const date = `${yy}-${String(mm).padStart(2, "0")}-01`;
                const n = dayNumber(date);
                if (n > end) break;
                if (n >= start && (mm - 1) % every === 0) ticks.push({ n, label: monthLabel(date, mm === 1 || every >= 6) });
                mm++;
            }
        }
        // Drop labels that would overlap.
        const px = width / Math.max(1, span);
        const out: { n: number; label: string }[] = [];
        for (const t of ticks) {
            const prev = out[out.length - 1];
            if (!prev || (t.n - prev.n) * px >= 44) out.push(t);
        }
        return out;
    }

    // ---------------------------------------------------------------------
    // Moods: the legend, with how often each was logged in the range
    // ---------------------------------------------------------------------

    private renderMoods(el: HTMLElement, stats: MentalStats, today: string) {
        const { settings } = this.plugin;
        const days = withinDays(stats.days, today, this.range);
        const lookup = moodLookup(settings.moodValues);
        const counts = new Map<string, number>();
        for (const d of days) {
            for (const mood of d.moods) {
                const name = lookup.get(mood.trim().toLowerCase())?.name ?? mood;
                counts.set(name, (counts.get(name) ?? 0) + 1);
            }
        }
        const head = el.createDiv({ cls: "symbol-atlas-mood-graph-head" });
        head.createDiv({ cls: "symbol-atlas-block-title", text: "Moods" });
        const rangeLabel = RANGES.find(([r]) => r === this.range)?.[1] ?? "";
        head.createDiv({
            cls: "symbol-atlas-meta",
            text: `${this.range === 0 ? "all time" : `last ${rangeLabel}`} · click one to mark its days`,
        });

        const rows: { name: string; value: number | null; count: number }[] = settings.moodValues.map((v) => ({
            name: v.name,
            value: v.value,
            count: counts.get(v.name) ?? 0,
        }));
        for (const [name, count] of counts) {
            if (!lookup.has(name.trim().toLowerCase())) rows.push({ name, value: null, count });
        }
        rows.sort((a, b) => (b.value ?? -99) - (a.value ?? -99) || b.count - a.count || a.name.localeCompare(b.name));
        const max = Math.max(1, ...rows.map((r) => r.count));

        const grid = el.createDiv({ cls: "symbol-atlas-mood-list" });
        for (const r of rows) {
            const row = grid.createDiv({ cls: "symbol-atlas-mood-row", attr: { role: "button", tabindex: "0" } });
            if (r.count === 0) row.addClass("is-unused");
            if (this.focus && r.name.toLowerCase() === this.focus.toLowerCase()) row.addClass("is-active");
            this.moodIcon(row, r.name);
            const info = row.createDiv({ cls: "symbol-atlas-mood-info" });
            const top = info.createDiv({ cls: "symbol-atlas-mood-name" });
            top.createSpan({ text: r.name });
            top.createSpan({
                cls: `symbol-atlas-mood-points ${pointsClass(r.value ?? 0)}`,
                text: r.value === null ? "not in list" : formatPoints(r.value),
            });
            const bar = info.createDiv({ cls: "symbol-atlas-mood-bar" });
            const fill = bar.createDiv({ cls: `symbol-atlas-mood-bar-fill ${pointsClass(r.value ?? 0)}` });
            fill.style.width = `${(r.count / max) * 100}%`;
            row.createDiv({ cls: "symbol-atlas-mood-count", text: r.count.toLocaleString() });
            const toggle = () => {
                this.focus = this.focus.toLowerCase() === r.name.toLowerCase() ? "" : r.name;
                this.app.workspace.requestSaveLayout();
                this.refresh();
            };
            row.addEventListener("click", toggle);
            row.addEventListener("keydown", (evt) => {
                if (evt.key === "Enter" || evt.key === " ") {
                    evt.preventDefault();
                    toggle();
                }
            });
        }
    }

    // ---------------------------------------------------------------------
    // Month and weekday averages
    // ---------------------------------------------------------------------

    private renderMonths(el: HTMLElement, stats: MentalStats) {
        el.createDiv({ cls: "symbol-atlas-block-title", text: "By month" });
        el.createDiv({ cls: "symbol-atlas-meta", text: "Average score of the days with a mood, all time." });
        const months = monthlyAverages(stats.days);
        if (months.length === 0) return;
        // Every month from the first to the last, so gaps show as gaps.
        const byKey = new Map(months.map((b) => [b.key, b]));
        const items = [];
        let [yy, mm] = months[0].key.split("-").map(Number);
        for (;;) {
            const key = `${yy}-${String(mm).padStart(2, "0")}`;
            if (key > months[months.length - 1].key) break;
            const b = byKey.get(key);
            const mo = MONTH_NAMES[mm - 1];
            items.push({
                label: mo.slice(0, 3),
                sub: mm === 1 || items.length === 0 ? String(yy) : "",
                value: b ? b.average : null,
                title: b
                    ? `${mo} ${yy}: ${b.average.toFixed(2)} over ${b.days} ${b.days === 1 ? "day" : "days"}`
                    : `${mo} ${yy}: no moods logged`,
            });
            if (++mm > 12) [yy, mm] = [yy + 1, 1];
        }
        this.barChart(el, items);
    }

    private renderWeekdays(el: HTMLElement, stats: MentalStats) {
        el.createDiv({ cls: "symbol-atlas-block-title", text: "By weekday" });
        el.createDiv({ cls: "symbol-atlas-meta", text: "Average score of the days with a mood, all time." });
        this.barChart(
            el,
            weekdayAverages(stats.days).map((b, i) => ({
                label: WEEKDAYS[i].slice(0, 3),
                sub: "",
                value: b.days ? b.average : null,
                title: `${WEEKDAYS[i]}: ${b.days ? b.average.toFixed(2) : "–"} over ${b.days} days`,
                show: true,
            }))
        );
    }

    // Bars up or down from the baseline.
    private barChart(
        el: HTMLElement,
        items: { label: string; sub: string; value: number | null; title: string; show?: boolean }[]
    ) {
        const baseline = this.plugin.settings.moodBaseline;
        const vals = items.map((i) => i.value).filter((v): v is number => v !== null);
        if (vals.length === 0) return;
        const reach = Math.max(1, ...vals.map((v) => Math.ceil(Math.abs(v - baseline) * 2) / 2));
        const H = 150;
        const m = { l: 26, r: 4, t: 14, b: items.some((i) => i.sub) ? 30 : 18 };
        const plotH = H - m.t - m.b;
        const y = (v: number) => m.t + ((baseline + reach - v) / (2 * reach)) * plotH;
        const box = el.createDiv({ cls: "symbol-atlas-mood-chart" });
        const W = Math.max(200, box.clientWidth || 300);
        const svg = box.createSvg("svg", {
            cls: "symbol-atlas-mood-svg",
            attr: { width: W, height: H, viewBox: `0 0 ${W} ${H}` },
        });
        const grid = svg.createSvg("g", { cls: "sa-grid" });
        for (const v of [baseline - reach, baseline, baseline + reach]) {
            grid.createSvg("line", { attr: { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) } });
            svgText(grid, "text", {
                cls: "sa-axis",
                text: Number.isInteger(v) ? String(v) : v.toFixed(1),
                attr: { x: m.l - 6, y: y(v) + 4, "text-anchor": "end" },
            });
        }
        const slot = (W - m.l - m.r) / items.length;
        const bw = Math.max(2, Math.min(36, slot * 0.7));
        const labelEvery = Math.ceil(28 / slot);
        items.forEach((it, i) => {
            const cx = m.l + slot * (i + 0.5);
            if (it.value !== null) {
                const y0 = y(baseline);
                const y1 = y(it.value);
                const r = svg.createSvg("rect", {
                    cls: ["sa-bar", it.value >= baseline ? "is-up" : "is-down"],
                    attr: { x: cx - bw / 2, y: Math.min(y0, y1), width: bw, height: Math.max(1, Math.abs(y1 - y0)) },
                });
                svgText(r, "title", { text: it.title });
                if (it.show) {
                    svgText(svg, "text", {
                        cls: "sa-value",
                        text: it.value.toFixed(1),
                        attr: { x: cx, y: it.value >= baseline ? y1 - 4 : y1 + 12, "text-anchor": "middle" },
                    });
                }
            }
            const nearSub = items.some((o, j) => o.sub && j !== i && Math.abs(j - i) < labelEvery);
            if (it.sub || (i % labelEvery === 0 && !nearSub)) {
                svgText(svg, "text", { cls: "sa-axis", text: it.label, attr: { x: cx, y: H - m.b + 14, "text-anchor": "middle" } });
            }
            if (it.sub) {
                svgText(svg, "text", { cls: "sa-axis is-sub", text: it.sub, attr: { x: cx, y: H - m.b + 27, "text-anchor": "middle" } });
            }
        });
        svg.createSvg("line", { cls: "sa-baseline", attr: { x1: m.l, x2: W - m.r, y1: y(baseline), y2: y(baseline) } });
    }

    // How the score works, from the settings.
    private renderValues(el: HTMLElement) {
        const { settings } = this.plugin;
        el.createDiv({ cls: "symbol-atlas-block-title", text: "How the score works" });
        const p = el.createDiv({ cls: "symbol-atlas-meta" });
        p.appendText(`Each day starts at ${settings.moodBaseline}, and every mood in its `);
        p.createEl("code", { text: settings.moodProperty });
        p.appendText(" property adds its points. ");
        settingsLink(this.plugin, p, "Change the values in settings.", "mental");
        const groups = new Map<number, string[]>();
        for (const v of settings.moodValues) groups.set(v.value, [...(groups.get(v.value) ?? []), v.name]);
        const list = el.createDiv({ cls: "symbol-atlas-mood-values" });
        for (const [value, names] of [...groups].sort(([a], [b]) => b - a)) {
            const row = list.createDiv({ cls: "symbol-atlas-mood-values-row" });
            row.createSpan({ cls: `symbol-atlas-mood-points ${pointsClass(value)}`, text: formatPoints(value) });
            const icons = row.createDiv({ cls: "symbol-atlas-mood-values-icons" });
            for (const n of names) {
                const s = icons.createSpan({ attr: { "aria-label": n } });
                this.moodIcon(s, n);
            }
        }
    }

    // ---------------------------------------------------------------------

    // The mood's image (from the icon setting), or its first letter.
    private moodIcon(parent: HTMLElement, mood: string) {
        const el = parent.createSpan({ cls: "symbol-atlas-mood-icon" });
        const src = this.iconSrc(mood);
        if (src) {
            el.createEl("img", { attr: { src, alt: mood, loading: "lazy", draggable: "false" } });
        } else {
            el.addClass("is-letter");
            el.setText(mood.trim().match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "?");
        }
    }

    private iconSrc(mood: string): string | null {
        if (this.iconCache.has(mood)) return this.iconCache.get(mood)!;
        const pattern = this.plugin.settings.moodIconPath;
        let src: string | null = null;
        if (pattern.includes("{mood}") && mood) {
            const f = this.app.vault.getAbstractFileByPath(normalizePath(moodIconPath(pattern, mood)));
            if (f instanceof TFile) src = this.app.vault.getResourcePath(f);
        }
        this.iconCache.set(mood, src);
        return src;
    }
}

// An SVG text or title element; createSvg has no `text` option.
function svgText(
    parent: SVGElement,
    tag: "text" | "title",
    o: { cls?: string; text: string; attr?: Record<string, string | number> }
): SVGElement {
    const el = parent.createSvg(tag, { cls: o.cls?.split(" "), attr: o.attr });
    el.textContent = o.text;
    return el;
}

function pointsClass(v: number): string {
    return v > 0 ? "is-up" : v < 0 ? "is-down" : "is-zero";
}

// A smooth line through the points that never overshoots them
// (monotone cubic interpolation).
function curve(pts: [number, number][]): string {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]} h0.01`;
    const n = pts.length;
    const dx: number[] = [];
    const slope: number[] = [];
    for (let i = 0; i < n - 1; i++) {
        dx.push(pts[i + 1][0] - pts[i][0] || 1e-6);
        slope.push((pts[i + 1][1] - pts[i][1]) / dx[i]);
    }
    const t: number[] = [slope[0]];
    for (let i = 1; i < n - 1; i++) {
        t.push(slope[i - 1] * slope[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / slope[i - 1] + (dx[i] + 2 * dx[i - 1]) / slope[i]));
    }
    t.push(slope[n - 2]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < n - 1; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        const h = dx[i] / 3;
        d += ` C${x0 + h},${y0 + t[i] * h} ${x1 - h},${y1 - t[i + 1] * h} ${x1},${y1}`;
    }
    return d;
}
