// Month calendar for the sidebar: each day opens (or creates) that day's
// journal entry, with dots for how many symbols were logged.
import { setIcon } from "obsidian";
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

    render(el: HTMLElement) {
        el.empty();
        el.addClass("symbol-atlas-calendar");
        const stats = this.plugin.getStats();
        const today = localToday();
        const active = activeEntryDate(this.plugin);
        const [year, month] = this.month.split("-").map(Number);

        const head = el.createDiv({ cls: "symbol-atlas-cal-head" });
        const title = head.createDiv({
            cls: "symbol-atlas-cal-title",
            attr: { "aria-label": `${MONTH_NAMES[month - 1]} ${year}` },
        });
        title.createSpan({ cls: "symbol-atlas-cal-month", text: MONTH_NAMES[month - 1].slice(0, 3) });
        title.createSpan({ cls: "symbol-atlas-cal-year", text: ` ${year}` });
        const nav = head.createDiv({ cls: "symbol-atlas-cal-nav" });
        const navButton = (icon: string, label: string, onClick: () => void) => {
            const b = nav.createDiv({ cls: "clickable-icon", attr: { "aria-label": label } });
            setIcon(b, icon);
            b.addEventListener("click", () => {
                onClick();
                this.render(el);
            });
            return b;
        };
        navButton("chevron-left", "Previous month", () => (this.month = shiftMonth(this.month, -1)));
        const todayBtn = nav.createDiv({
            cls: "clickable-icon symbol-atlas-cal-today",
            text: "Today",
            attr: { "aria-label": "Show this month" },
        });
        todayBtn.addEventListener("click", () => {
            this.showToday();
            this.render(el);
        });
        navButton("chevron-right", "Next month", () => (this.month = shiftMonth(this.month, 1)));

        const weekStartsMonday = this.plugin.settings.calendarWeekStart !== "sunday";
        const grid = el.createDiv({ cls: "symbol-atlas-cal-grid", attr: { role: "grid" } });
        const order = weekStartsMonday ? [0, 1, 2, 3, 4, 5, 6] : [6, 0, 1, 2, 3, 4, 5];
        for (const w of order) {
            const head = grid.createDiv({ cls: "symbol-atlas-cal-weekday", attr: { "aria-hidden": "true" } });
            head.createSpan({ cls: "symbol-atlas-cal-weekday-long", text: WEEKDAYS[w].slice(0, 3) });
            head.createSpan({ cls: "symbol-atlas-cal-weekday-short", text: WEEKDAYS[w].slice(0, 1) });
        }

        const first = `${this.month}-01`;
        const lead = (weekdayIndex(first) - (weekStartsMonday ? 0 : 6) + 7) % 7;
        const start = dayNumber(first) - lead;
        const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const cells = Math.ceil((lead + daysInMonth) / 7) * 7;

        for (let i = 0; i < cells; i++) {
            const date = dateFromDayNumber(start + i);
            this.renderDay(grid, date, stats, today, active);
        }
    }

    private renderDay(grid: HTMLElement, date: string, stats: JournalStats, today: string, active: string | null) {
        const day = Number(date.slice(8));
        const hasEntry = stats.journalDates.has(date);
        const symbols = [...(stats.daySymbols.get(date) ?? [])];
        const cell = grid.createEl("button", { cls: "symbol-atlas-cal-day" });
        cell.createSpan({ cls: "symbol-atlas-cal-num", text: String(day) });
        if (date.slice(0, 7) !== this.month) cell.addClass("is-other-month");
        if (date === today) cell.addClass("is-today");
        if (date === active) cell.addClass("is-active");
        if (hasEntry) cell.addClass("has-entry");

        const words = stats.dayWords.get(date) ?? 0;
        const { calendarDots, calendarWordsPerDot } = this.plugin.settings;
        const count =
            calendarDots === "words" ? Math.ceil(words / Math.max(1, calendarWordsPerDot)) : symbols.length;
        const dots = cell.createDiv({ cls: "symbol-atlas-cal-dots" });
        if (hasEntry && count === 0) dots.createDiv({ cls: "symbol-atlas-cal-dot is-hollow" });
        for (let i = 0; i < Math.min(count, MAX_DOTS); i++) dots.createDiv({ cls: "symbol-atlas-cal-dot" });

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

function shiftMonth(month: string, by: number): string {
    const [y, m] = month.split("-").map(Number);
    const n = y * 12 + (m - 1) + by;
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
}
