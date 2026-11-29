// Month calendar for the sidebar: each day opens (or creates) that day's
// journal entry, with dots for how many symbols were logged.
import { Platform } from "obsidian";
import type SymbolAtlasPlugin from "../main";
import { activeEntryDate, findEntry } from "./journal";
import { JournalStats, MONTH_NAMES, WEEKDAYS, dateFromDayNumber, dayNumber, localToday, weekdayIndex } from "./stats";
import { symbolForKey } from "./viewUtils";

const MAX_DOTS = 5;

export class JournalCalendar {
    private month: string; // "YYYY-MM" being shown

    constructor(
        private plugin: SymbolAtlasPlugin,
        private hoverSource: string,
        private hoverParent: any,
        private onOpenDay: (date: string, evt: MouseEvent) => void
    ) {
        this.month = localToday().slice(0, 7);
    }

    showToday() {
        this.month = localToday().slice(0, 7);
    }

    // The markup mirrors the Calendar plugin's (div#calendar-container with
    // .nav, table.calendar, .day, .dot-container, svg.dot), so themes and
    // snippets that style that plugin style this calendar the same way.
    render(el: HTMLElement) {
        el.empty();
        el.addClass("symbol-atlas-calendar");
        const stats = this.plugin.getStats();
        const today = localToday();
        const active = activeEntryDate(this.plugin);
        const [year, month] = this.month.split("-").map(Number);

        const container = el.createDiv({ cls: "container", attr: { id: "calendar-container" } });
        if (Platform.isMobile) container.addClass("is-mobile");

        const nav = container.createDiv({ cls: "nav" });
        if (Platform.isMobile) nav.addClass("is-mobile");
        const title = nav.createEl("h3", { cls: "title", attr: { "aria-label": `${MONTH_NAMES[month - 1]} ${year}` } });
        title.createSpan({ cls: "month", text: MONTH_NAMES[month - 1].slice(0, 3) });
        title.appendText(" ");
        title.createSpan({ cls: "year", text: String(year) });
        const rightNav = nav.createDiv({ cls: "right-nav" });
        const go = (action: () => void) => () => {
            action();
            this.render(el);
        };
        arrow(rightNav, "left", "Previous month", go(() => (this.month = shiftMonth(this.month, -1))));
        const reset = rightNav.createDiv({ cls: "reset-button", text: "Today", attr: { "aria-label": "Show this month" } });
        reset.addEventListener("click", go(() => this.showToday()));
        arrow(rightNav, "right", "Next month", go(() => (this.month = shiftMonth(this.month, 1))));

        const weekStartsMonday = this.plugin.settings.calendarWeekStart !== "sunday";
        const order = weekStartsMonday ? [0, 1, 2, 3, 4, 5, 6] : [6, 0, 1, 2, 3, 4, 5];
        const table = container.createEl("table", { cls: "calendar" });
        const colgroup = table.createEl("colgroup");
        for (const w of order) colgroup.createEl("col", { cls: w >= 5 ? "weekend" : "" });
        const headRow = table.createEl("thead").createEl("tr");
        for (const w of order) {
            const th = headRow.createEl("th", { attr: { "aria-label": WEEKDAYS[w] } });
            th.createSpan({ cls: "symbol-atlas-cal-weekday-long", text: WEEKDAYS[w].slice(0, 3) });
            th.createSpan({ cls: "symbol-atlas-cal-weekday-short", text: WEEKDAYS[w].slice(0, 1) });
        }

        const first = `${this.month}-01`;
        const lead = (weekdayIndex(first) - (weekStartsMonday ? 0 : 6) + 7) % 7;
        const start = dayNumber(first) - lead;
        const cells = 6 * 7; // always six weeks, like the Calendar plugin

        const tbody = table.createEl("tbody");
        let row: HTMLElement | null = null;
        for (let i = 0; i < cells; i++) {
            if (i % 7 === 0) row = tbody.createEl("tr");
            this.renderDay(row!.createEl("td"), dateFromDayNumber(start + i), stats, today, active);
        }
    }

    private renderDay(td: HTMLElement, date: string, stats: JournalStats, today: string, active: string | null) {
        const day = Number(date.slice(8));
        const hasEntry = stats.journalDates.has(date);
        const symbols = [...(stats.daySymbols.get(date) ?? [])];
        const cell = td.createDiv({ cls: "day", attr: { role: "button", tabindex: "0" } });
        cell.appendText(String(day));
        if (hasEntry) cell.addClass("has-note");
        if (date.slice(0, 7) !== this.month) cell.addClass("adjacent-month");
        if (date === today) cell.addClass("today");
        if (date === active) cell.addClass("active");

        // Words: exactly like the Calendar plugin (its word count, one dot per
        // full `perDot` words, at least one for any entry). Symbols: one per symbol, hollow if none.
        const words = stats.dayWords.get(date) ?? 0;
        const { calendarDots, calendarWordsPerDot } = this.plugin.settings;
        const dots = cell.createDiv({ cls: "dot-container" });
        if (hasEntry) {
            const filled =
                calendarDots === "words"
                    ? Math.max(1, Math.floor((stats.dayDotWords.get(date) ?? 0) / Math.max(1, calendarWordsPerDot)))
                    : symbols.length;
            if (filled === 0) dot(dots, false);
            for (let i = 0; i < Math.min(filled, MAX_DOTS); i++) dot(dots, true);
        }

        const [y, m] = date.split("-").map(Number);
        let label = `${WEEKDAYS[weekdayIndex(date)].slice(0, 3)}, ${MONTH_NAMES[m - 1].slice(0, 3)} ${day}, ${y}`;
        if (symbols.length > 0) {
            label += `\n${symbols.map((k) => symbolForKey(this.plugin, k)?.emoji ?? k).join(" ")}`;
        } else if (hasEntry) {
            label += "\nNo symbols logged";
        }
        if (this.plugin.settings.peopleEnabled) {
            const people = this.plugin.getPeople();
            const names = (people.dayPeople.get(date) ?? []).map((k) => people.people.get(k)?.name).filter(Boolean);
            if (names.length > 0) label += `\nWith ${names.join(", ")}`;
        }
        if (hasEntry) {
            label += `\n${words.toLocaleString()} word${words === 1 ? "" : "s"}`;
        } else {
            label += "\nNo entry yet";
        }
        cell.setAttribute("aria-label", label);

        cell.addEventListener("click", (evt) => this.onOpenDay(date, evt));
        cell.addEventListener("keydown", (evt) => {
            if (evt.key === "Enter" || evt.key === " ") {
                evt.preventDefault();
                this.onOpenDay(date, evt as unknown as MouseEvent);
            }
        });
        cell.addEventListener("mouseover", (evt) => {
            const file = hasEntry ? findEntry(this.plugin, date) : null;
            if (!file) return;
            this.plugin.app.workspace.trigger("hover-link", {
                event: evt,
                source: this.hoverSource,
                hoverParent: this.hoverParent,
                targetEl: cell,
                linktext: file.path,
                sourcePath: "",
            });
        });
    }
}

const SVG_NS = "http://www.w3.org/2000/svg";

// The Calendar plugin's dot: a radius-2 circle in a 6×6 box.
function dot(parent: HTMLElement, filled: boolean) {
    const svg = parent.createSvg("svg", { cls: filled ? ["dot", "filled"] : "hollow", attr: { viewBox: "0 0 6 6", xmlns: SVG_NS } });
    svg.createSvg("circle", { attr: { cx: "3", cy: "3", r: "2" } });
}

// The Calendar plugin's month arrow (a solid chevron).
function arrow(parent: HTMLElement, direction: "left" | "right", label: string, onClick: () => void) {
    const div = parent.createDiv({ cls: direction === "right" ? ["arrow", "right"] : "arrow", attr: { "aria-label": label } });
    if (Platform.isMobile) div.addClass("is-mobile");
    const svg = div.createSvg("svg", { attr: { focusable: "false", role: "img", xmlns: SVG_NS, viewBox: "0 0 320 512" } });
    svg.createSvg("path", {
        attr: {
            fill: "currentColor",
            d: "M34.52 239.03L228.87 44.69c9.37-9.37 24.57-9.37 33.94 0l22.67 22.67c9.36 9.36 9.37 24.52.04 33.9L131.49 256l154.02 154.75c9.34 9.38 9.32 24.54-.04 33.9l-22.67 22.67c-9.37 9.37-24.57 9.37-33.94 0L34.52 272.97c-9.37-9.37-9.37-24.57 0-33.94z",
        },
    });
    div.addEventListener("click", onClick);
}

function shiftMonth(month: string, by: number): string {
    const [y, m] = month.split("-").map(Number);
    const n = y * 12 + (m - 1) + by;
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
}
