import { Component, ItemView, MarkdownRenderer, ViewStateResult, WorkspaceLeaf, setIcon } from "obsidian";
import type SymbolAtlasPlugin from "../main";
import { NO_SYMBOL, Paragraph, PeopleStats, Person, filterPeople } from "./people";
import { peopleMarkers, renderAvatar, typesOf } from "./peopleData";
import { WEEKDAYS, dayNumber, formatShortDate, localToday, weekdayIndex } from "./stats";
import { daysAgo, highlight, openNote, paneFor, settingsLink, symbolForKey } from "./viewUtils";

export const VIEW_TYPE_SYMBOL_PEOPLE = "symbol-atlas-people";

type PeopleSort = "days" | "recent" | "alpha";
type NoteFilter = "has" | "none" | "all";
type Layout = "cards" | "icons";

const PAGE_SIZE = 40;
const WIDE_PX = 760;

interface DayGroup {
    date: string;
    path: string;
    people: string[]; // person keys (when showing everyone)
    paragraphs: Paragraph[];
    listed: boolean; // the selected person is in the property that day
}

interface PeopleState {
    person?: string;
    layout?: Layout;
    sort?: PeopleSort;
    noteFilter?: NoteFilter;
    symbol?: string;
}

// Everyone you connected with, like the symbol explorer: a grid of people
// on one side and, on the other, the days with them and what you wrote.
export class SymbolPeopleView extends ItemView {
    plugin: SymbolAtlasPlugin;
    private selected = ""; // person key, or "" for everyone
    private personQuery = "";
    private entryQuery = "";
    private sort: PeopleSort = "days";
    private noteFilter: NoteFilter = "has";
    private typeFilter = "";
    private symbolFilter = ""; // a people symbol, NO_SYMBOL, or "" for all
    private layout: Layout = "cards";
    private shown = PAGE_SIZE;
    private entriesRendered = false;

    private pageEl: HTMLElement;
    private offEl: HTMLElement;
    private statusEl: HTMLElement;
    private gridEl: HTMLElement;
    private layoutToggle: HTMLElement;
    private sortSelect: HTMLSelectElement;
    private typeSelect: HTMLSelectElement;
    private noteButtons: HTMLElement;
    private symbolButtons: HTMLElement;
    private detailEl: HTMLElement;
    private detailHeadEl: HTMLElement;
    private entryCountEl: HTMLElement;
    private entriesEl: HTMLElement;
    private renderScope: Component | null = null;

    constructor(leaf: WorkspaceLeaf, plugin: SymbolAtlasPlugin) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType(): string {
        return VIEW_TYPE_SYMBOL_PEOPLE;
    }

    getDisplayText(): string {
        const p = this.selected ? this.person(this.selected) : undefined;
        return p ? p.name : "People";
    }

    getIcon(): string {
        return "users";
    }

    getState(): Record<string, unknown> {
        const state: PeopleState = {
            person: this.selected,
            layout: this.layout,
            sort: this.sort,
            noteFilter: this.noteFilter,
            symbol: this.symbolFilter,
        };
        return { ...super.getState(), ...state };
    }

    async setState(state: unknown, result: ViewStateResult): Promise<void> {
        const s = (state ?? {}) as PeopleState;
        if (s.layout === "cards" || s.layout === "icons") this.layout = s.layout;
        if (s.sort && ["days", "recent", "alpha"].includes(s.sort)) this.sort = s.sort;
        if (s.noteFilter && ["has", "none", "all"].includes(s.noteFilter)) this.noteFilter = s.noteFilter;
        if (typeof s.symbol === "string") this.symbolFilter = s.symbol;
        if (typeof s.person === "string") this.select(s.person, false);
        await super.setState(state, result);
        if (this.sortSelect) this.sortSelect.value = this.sort;
        this.syncNoteButtons();
        this.refresh();
    }

    async onOpen() {
        const root = this.contentEl;
        root.empty();
        root.addClass("symbol-atlas-explorer-page");
        this.offEl = root.createDiv({ cls: "symbol-atlas-empty symbol-atlas-people-off" });
        const page = (this.pageEl = root.createDiv({ cls: "symbol-atlas-explorer symbol-atlas-people" }));

        const header = page.createDiv({ cls: "symbol-atlas-page-header" });
        header.createEl("h2", { text: "People" });
        const tools = header.createDiv({ cls: "symbol-atlas-status" });
        this.statusEl = tools.createDiv({ cls: "symbol-atlas-meta" });
        const explore = tools.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Open symbol explorer" } });
        setIcon(explore, "telescope");
        explore.addEventListener("click", () => this.plugin.openExplorer());
        const stats = tools.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Open stats" } });
        setIcon(stats, "bar-chart-3");
        stats.addEventListener("click", () => this.plugin.openStatsPage());

        // Applies to both columns: who's listed, their day counts, and the days.
        this.symbolButtons = page.createDiv({
            cls: "symbol-atlas-segmented symbol-atlas-people-symbols",
            attr: { role: "group", "aria-label": "Filter by symbol" },
        });

        const body = page.createDiv({ cls: "symbol-atlas-explorer-body" });

        // Left: the people.
        const left = body.createDiv({ cls: "symbol-atlas-explorer-col is-symbols" });
        const controls = left.createDiv({ cls: "symbol-atlas-controls" });
        const search = controls.createEl("input", {
            type: "search",
            cls: "symbol-atlas-search",
            attr: { placeholder: "Search people…", "aria-label": "Search people" },
        });
        search.addEventListener("input", () => {
            this.personQuery = search.value;
            this.renderGrid();
        });
        this.sortSelect = controls.createEl("select", { cls: "dropdown symbol-atlas-sort", attr: { "aria-label": "Sort people" } });
        const sorts: [PeopleSort, string][] = [
            ["days", "Most days"],
            ["recent", "Most recent"],
            ["alpha", "A–Z"],
        ];
        for (const [value, label] of sorts) this.sortSelect.createEl("option", { value, text: label });
        this.sortSelect.value = this.sort;
        this.sortSelect.addEventListener("change", () => {
            this.sort = this.sortSelect.value as PeopleSort;
            this.renderGrid();
            this.app.workspace.requestSaveLayout();
        });
        this.layoutToggle = controls.createDiv({ cls: "clickable-icon" });
        this.layoutToggle.addEventListener("click", () => {
            this.layout = this.layout === "cards" ? "icons" : "cards";
            this.renderGrid();
            this.app.workspace.requestSaveLayout();
        });

        const filters = left.createDiv({ cls: "symbol-atlas-people-filters" });
        this.noteButtons = filters.createDiv({ cls: "symbol-atlas-segmented", attr: { role: "group", "aria-label": "People notes" } });
        const noteFilters: [NoteFilter, string, string][] = [
            ["has", "With note", "People with a note in your vault"],
            ["none", "Without", "Plain names with no note"],
            ["all", "All", "Everyone"],
        ];
        for (const [value, label, tip] of noteFilters) {
            const btn = this.noteButtons.createEl("button", { text: label, attr: { "data-filter": value, "aria-label": tip } });
            btn.addEventListener("click", () => {
                this.noteFilter = value;
                this.syncNoteButtons();
                this.renderGrid();
                this.app.workspace.requestSaveLayout();
            });
        }
        this.syncNoteButtons();
        this.typeSelect = filters.createEl("select", { cls: "dropdown symbol-atlas-sort", attr: { "aria-label": "Filter by type" } });
        this.typeSelect.addEventListener("change", () => {
            this.typeFilter = this.typeSelect.value;
            this.renderGrid();
        });
        this.gridEl = left.createDiv();

        // Right: days with the selected person, or with anyone.
        this.detailEl = body.createDiv({ cls: "symbol-atlas-explorer-col is-entries" });
        this.detailHeadEl = this.detailEl.createDiv({ cls: "symbol-atlas-detail-head" });
        const filter = this.detailEl.createDiv({ cls: "symbol-atlas-controls" });
        const entrySearch = filter.createEl("input", {
            type: "search",
            cls: "symbol-atlas-search",
            attr: { placeholder: "Search what you wrote…", "aria-label": "Search paragraphs" },
        });
        entrySearch.addEventListener("input", () => {
            this.entryQuery = entrySearch.value;
            this.shown = PAGE_SIZE;
            this.renderEntries();
        });
        this.entryCountEl = this.detailEl.createDiv({ cls: "symbol-atlas-meta symbol-atlas-entry-count" });
        this.entriesEl = this.detailEl.createDiv({ cls: "symbol-atlas-days" });
        this.registerDomEvent(this.entriesEl, "click", (evt) => this.onEntryLinkClick(evt));
        this.registerDomEvent(this.entriesEl, "mouseover", (evt) => this.onEntryLinkHover(evt));

        this.refresh();
    }

    async onClose() {
        this.renderScope?.unload();
        this.renderScope = null;
        this.contentEl.empty();
    }

    refresh() {
        if (!this.gridEl) return;
        const enabled = this.plugin.settings.peopleEnabled;
        this.pageEl.toggle(enabled);
        this.offEl.toggle(!enabled);
        if (!enabled) {
            this.offEl.empty();
            this.offEl.appendText("People is turned off. ");
            settingsLink(this.plugin, this.offEl, "Turn it on in settings.");
            return;
        }
        if (this.selected && !this.person(this.selected) && this.plugin.index.ready && !this.plugin.index.building) {
            this.select("", false);
        }
        this.renderStatus();
        this.renderSymbols();
        this.renderTypes();
        this.renderGrid();
        if (this.plugin.index.building && this.entriesRendered) return;
        const scrollers = [this.detailEl, this.contentEl];
        const tops = scrollers.map((e) => e.scrollTop);
        const restore = () => scrollers.forEach((e, i) => (e.scrollTop = tops[i]));
        this.renderEntries().then(restore);
        restore();
    }

    select(key: string, scroll = true) {
        if (key === this.selected) return;
        this.selected = key;
        this.shown = PAGE_SIZE;
        if (!this.gridEl) return;
        this.renderGrid();
        this.renderEntries();
        (this.leaf as any).updateHeader?.();
        this.app.workspace.requestSaveLayout();
        if (scroll && key && this.contentEl.clientWidth < WIDE_PX) {
            this.detailEl.scrollIntoView({ block: "start", behavior: "smooth" });
        }
    }

    private person(key: string): Person | undefined {
        return this.plugin.getPeople().people.get(key);
    }

    // Everyone, narrowed to the symbol filter.
    private filtered(): PeopleStats {
        return filterPeople(this.plugin.getPeople(), this.symbolFilter);
    }

    private syncNoteButtons() {
        this.noteButtons?.querySelectorAll("button").forEach((b) => b.toggleClass("is-active", b.dataset.filter === this.noteFilter));
    }

    // ---------------------------------------------------------------------
    // Header and people grid
    // ---------------------------------------------------------------------

    private renderStatus() {
        const { index } = this.plugin;
        if (index.building) {
            this.statusEl.setText(`Indexing notes… ${index.progress.done}/${index.progress.total}`);
            return;
        }
        if (!index.ready) {
            this.statusEl.setText("Loading index…");
            return;
        }
        const { people, dayPeople } = this.plugin.getPeople();
        this.statusEl.setText(
            `${people.size.toLocaleString()} ${people.size === 1 ? "person" : "people"} · ${dayPeople.size.toLocaleString()} ${
                dayPeople.size === 1 ? "day" : "days"
            } with someone`
        );
    }

    private renderSymbols() {
        const el = this.symbolButtons;
        const markers = peopleMarkers(this.plugin);
        if (this.symbolFilter !== NO_SYMBOL && !markers.includes(this.symbolFilter)) this.symbolFilter = "";
        if (markers.length === 0) this.symbolFilter = "";
        const options: [string, string, string][] = [
            ["", "All", "Every day with someone"],
            ...markers.map((m): [string, string, string] => {
                const s = symbolForKey(this.plugin, m);
                return [m, s?.emoji ?? m, `Only entries logged with ${s?.name ?? m}`];
            }),
            [NO_SYMBOL, "No symbol", `Only in ${this.plugin.settings.peopleProperty}, with nothing written about them`],
        ];
        el.empty();
        el.toggle(markers.length > 0);
        for (const [value, label, tip] of options) {
            const active = value === this.symbolFilter;
            const btn = el.createEl("button", { text: label, attr: { "aria-label": tip, "aria-pressed": String(active) } });
            btn.toggleClass("is-active", active);
            btn.addEventListener("click", () => {
                this.symbolFilter = value;
                this.shown = PAGE_SIZE;
                el.querySelectorAll("button").forEach((b) => {
                    b.toggleClass("is-active", b === btn);
                    b.setAttribute("aria-pressed", String(b === btn));
                });
                this.renderGrid();
                this.renderEntries();
                this.app.workspace.requestSaveLayout();
            });
        }
    }

    private renderTypes() {
        const types = new Set<string>();
        for (const p of this.plugin.getPeople().people.values()) for (const t of typesOf(this.plugin, p.path)) types.add(t);
        const sorted = [...types].sort((a, b) => a.localeCompare(b));
        this.typeSelect.empty();
        this.typeSelect.createEl("option", { value: "", text: "All types" });
        for (const t of sorted) this.typeSelect.createEl("option", { value: t, text: t });
        if (!sorted.includes(this.typeFilter)) this.typeFilter = "";
        this.typeSelect.value = this.typeFilter;
        this.typeSelect.toggle(sorted.length > 0);
    }

    private renderGrid() {
        const el = this.gridEl;
        el.empty();
        setIcon(this.layoutToggle, this.layout === "cards" ? "layout-grid" : "layout-list");
        this.layoutToggle.setAttribute("aria-label", this.layout === "cards" ? "Show icons only" : "Show cards");

        const { people } = this.filtered();
        const q = this.personQuery.trim().toLowerCase();
        let items = [...people.values()].map((p) => ({ p, types: typesOf(this.plugin, p.path) }));
        if (this.noteFilter === "has") items = items.filter(({ p }) => p.path);
        else if (this.noteFilter === "none") items = items.filter(({ p }) => !p.path);
        if (this.typeFilter) items = items.filter(({ types }) => types.includes(this.typeFilter));
        if (q) items = items.filter(({ p, types }) => `${p.name} ${types.join(" ")}`.toLowerCase().includes(q));
        const byName = (a: { p: Person }, b: { p: Person }) => a.p.name.localeCompare(b.p.name);
        const last = (p: Person) => (p.lastDate ? dayNumber(p.lastDate) : 0);
        if (this.sort === "days") items.sort((a, b) => b.p.days.size - a.p.days.size || byName(a, b));
        else if (this.sort === "recent") items.sort((a, b) => last(b.p) - last(a.p) || byName(a, b));
        else items.sort(byName);

        if (items.length === 0) {
            el.className = "";
            const box = el.createDiv({ cls: "symbol-atlas-empty" });
            if (people.size > 0 || this.symbolFilter) box.setText("No people match.");
            else if (!this.plugin.index.ready) box.setText("Indexing notes…");
            else {
                box.appendText(`No one found in "${this.plugin.settings.peopleProperty}" or in people paragraphs yet. `);
                settingsLink(this.plugin, box, "Check the people settings.");
            }
            return;
        }

        const today = localToday();
        el.className = this.layout === "cards" ? "symbol-atlas-xcards symbol-atlas-people-cards" : "symbol-atlas-people-icons";
        for (const { p, types } of items) {
            const n = p.days.size;
            const active = p.key === this.selected;
            const label = `${p.name}: ${n} ${n === 1 ? "day" : "days"}`;
            const item = el.createEl("button", {
                cls: this.layout === "cards" ? "symbol-atlas-xcard" : "symbol-atlas-person-icon",
                attr: { "aria-pressed": String(active), "aria-label": label },
            });
            renderAvatar(this.plugin, item.createDiv(), p.path, p.name);
            if (this.layout === "cards") {
                const text = item.createDiv({ cls: "symbol-atlas-text" });
                text.createDiv({ cls: "symbol-atlas-name", text: p.name });
                const meta = [types.join(", "), p.lastDate ? `last ${daysAgo(p.lastDate, today)}` : ""].filter(Boolean);
                text.createDiv({ cls: "symbol-atlas-meta", text: meta.join(" · ") });
                item.createSpan({ cls: "symbol-atlas-xcard-count", text: n.toLocaleString() });
            } else {
                item.createSpan({ cls: "symbol-atlas-chip-count", text: String(n) });
            }
            item.toggleClass("is-active", active);
            item.addEventListener("click", () => this.select(active ? "" : p.key));
        }
    }

    // ---------------------------------------------------------------------
    // Days
    // ---------------------------------------------------------------------

    private groups(data: PeopleStats): DayGroup[] {
        if (this.selected) {
            const p = data.people.get(this.selected);
            if (!p) return [];
            return [...p.days.values()]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((d) => ({ date: d.date, path: d.path, people: [], paragraphs: d.paragraphs, listed: d.listed }));
        }
        const journal = this.plugin.getStats().journalPaths;
        return [...data.dayPeople.keys()]
            .sort((a, b) => b.localeCompare(a))
            .map((date) => ({
                date,
                path: journal.get(date) ?? data.dayParagraphs.get(date)?.[0]?.path ?? "",
                people: data.dayPeople.get(date) ?? [],
                paragraphs: data.dayParagraphs.get(date) ?? [],
                listed: false,
            }));
    }

    private renderEntries(): Promise<unknown> {
        this.entriesRendered = true;
        const data = this.filtered();
        const today = localToday();
        this.renderDetailHead(data, today);

        this.renderScope?.unload();
        this.renderScope = new Component();
        this.renderScope.load();
        const el = this.entriesEl;
        el.empty();

        const all = this.groups(data);
        const q = this.entryQuery.trim().toLowerCase();
        const groups = q
            ? all
                  .map((g) => ({
                      ...g,
                      paragraphs: g.paragraphs.filter((p) => p.text.toLowerCase().includes(q)),
                      people: g.people,
                      nameHit: g.people.some((k) => data.people.get(k)?.name.toLowerCase().includes(q)),
                  }))
                  .filter((g) => g.paragraphs.length > 0 || g.nameHit)
            : all;

        const days = (n: number) => `${n.toLocaleString()} ${n === 1 ? "day" : "days"}`;
        this.entryCountEl.setText(q ? `${days(groups.length)} of ${all.length.toLocaleString()} match` : "");
        this.entryCountEl.toggle(!!q);

        if (groups.length === 0) {
            el.createDiv({
                cls: "symbol-atlas-empty",
                text: q || (this.symbolFilter && this.plugin.index.ready) ? "Nothing matches." : this.plugin.index.ready ? "No days yet." : "Indexing notes…",
            });
            return Promise.resolve();
        }

        const rendering: Promise<unknown>[] = [];
        for (const g of groups.slice(0, this.shown)) this.renderGroup(el, g, data, today, q, rendering);
        if (groups.length > this.shown) {
            const rest = groups.length - this.shown;
            const more = el.createEl("button", { cls: "symbol-atlas-more", text: `Show more (${days(rest)} more)` });
            more.addEventListener("click", () => {
                this.shown += PAGE_SIZE;
                this.renderEntries();
            });
        }
        return Promise.all(rendering);
    }

    private renderDetailHead(data: PeopleStats, today: string) {
        const el = this.detailHeadEl;
        el.empty();
        // Someone with no days under the symbol filter still gets their heading.
        const p = this.selected ? this.person(this.selected) : undefined;
        const title = el.createDiv({ cls: "symbol-atlas-detail-title" });
        if (!p) {
            const text = title.createDiv({ cls: "symbol-atlas-text" });
            text.createDiv({ cls: "symbol-atlas-name", text: "Everyone" });
            text.createDiv({ cls: "symbol-atlas-subtitle", text: "Pick someone to see only your days with them." });
            return;
        }
        const avatar = title.createDiv();
        renderAvatar(this.plugin, avatar, p.path, p.name);
        avatar.addClass("is-large");
        const text = title.createDiv({ cls: "symbol-atlas-text" });
        const name = text.createDiv({ cls: "symbol-atlas-name", text: p.name });
        const types = typesOf(this.plugin, p.path);
        if (types.length) text.createDiv({ cls: "symbol-atlas-subtitle", text: types.join(", ") });
        if (p.path) {
            const path = p.path;
            name.addClass("symbol-atlas-person-link");
            name.addEventListener("mouseover", (evt) => this.hover(evt, name, path));
            const open = title.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Open their note" } });
            setIcon(open, "file-text");
            open.addEventListener("click", (evt) => openNote(this.app, path, 0, paneFor(evt)));
            name.addEventListener("click", (evt) => openNote(this.app, path, 0, paneFor(evt)));
        }
        const close = title.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Show everyone" } });
        setIcon(close, "x");
        close.addEventListener("click", () => this.select(""));

        const shown = data.people.get(p.key);
        const n = shown?.days.size ?? 0;
        const facts = [`${n.toLocaleString()} ${n === 1 ? "day" : "days"}`];
        if (shown?.firstDate) facts.push(`since ${formatShortDate(shown.firstDate, today)}`);
        if (shown?.lastDate) facts.push(`last ${daysAgo(shown.lastDate, today)}`);
        const written = [...(shown?.days.values() ?? [])].filter((d) => d.paragraphs.length > 0).length;
        if (written > 0 && !this.symbolFilter) facts.push(`written about on ${written}`);
        el.createDiv({ cls: "symbol-atlas-meta", text: facts.join(" · ") });
    }

    private renderGroup(parent: HTMLElement, g: DayGroup, data: PeopleStats, today: string, q: string, rendering: Promise<unknown>[]) {
        const group = parent.createDiv({ cls: "symbol-atlas-day" });
        const head = group.createDiv({ cls: "symbol-atlas-day-head" });
        const link = head.createEl("a", {
            cls: "symbol-atlas-day-link",
            text: formatShortDate(g.date, today),
            href: "#",
            attr: { "aria-label": `Open ${g.path.replace(/\.md$/i, "")}`, "data-tooltip-position": "top" },
        });
        link.addEventListener("click", (evt) => {
            evt.preventDefault();
            if (g.path) openNote(this.app, g.path, 0, paneFor(evt));
        });
        link.addEventListener("mouseover", (evt) => g.path && this.hover(evt, link, g.path));
        head.createSpan({ cls: "symbol-atlas-meta", text: WEEKDAYS[weekdayIndex(g.date)] });
        const ago = dayNumber(today) - dayNumber(g.date);
        if (ago >= 0 && ago < 7) head.createSpan({ cls: "symbol-atlas-meta", text: `· ${daysAgo(g.date, today)}` });

        if (g.people.length > 0) {
            const chips = group.createDiv({ cls: "symbol-atlas-people-chips" });
            for (const key of g.people) {
                const p = data.people.get(key);
                if (!p) continue;
                const chip = chips.createEl("button", { cls: "symbol-atlas-person-chip", attr: { "aria-label": `Show only ${p.name}` } });
                renderAvatar(this.plugin, chip.createDiv(), p.path, p.name);
                chip.createSpan({ text: p.name });
                chip.addEventListener("click", () => this.select(key));
            }
        }

        for (const para of g.paragraphs) {
            const item = group.createDiv({ cls: "symbol-atlas-mention" });
            const s = symbolForKey(this.plugin, para.token);
            item.createSpan({
                cls: "symbol-atlas-mention-symbol",
                text: s?.emoji ?? para.token,
                attr: s ? { "aria-label": s.name } : {},
            });
            const body = item.createDiv({ cls: "symbol-atlas-mention-body markdown-rendered" });
            body.dataset.path = para.path;
            rendering.push(
                MarkdownRenderer.render(this.app, para.text, body, para.path, this.renderScope!).then(() => {
                    if (q) highlight(body, q);
                })
            );
            const jump = item.createDiv({ cls: "clickable-icon symbol-atlas-mention-open", attr: { "aria-label": "Open at this line" } });
            setIcon(jump, "arrow-up-right");
            jump.addEventListener("click", (evt) => openNote(this.app, para.path, para.line, paneFor(evt)));
        }
        if (this.selected && g.paragraphs.length === 0) {
            group.createDiv({
                cls: "symbol-atlas-meta symbol-atlas-people-listed",
                text: g.listed ? `In ${this.plugin.settings.peopleProperty}, nothing written about them.` : "Mentioned that day.",
            });
        }
    }

    private onEntryLinkClick(evt: MouseEvent) {
        const a = (evt.target as HTMLElement).closest("a.internal-link") as HTMLAnchorElement | null;
        if (!a) return;
        evt.preventDefault();
        const target = a.dataset.href ?? a.getAttribute("href") ?? "";
        const source = (a.closest("[data-path]") as HTMLElement | null)?.dataset.path ?? "";
        this.app.workspace.openLinkText(target, source, paneFor(evt));
    }

    private onEntryLinkHover(evt: MouseEvent) {
        const a = (evt.target as HTMLElement).closest("a.internal-link") as HTMLAnchorElement | null;
        if (!a) return;
        const target = a.dataset.href ?? a.getAttribute("href") ?? "";
        const source = (a.closest("[data-path]") as HTMLElement | null)?.dataset.path ?? "";
        this.app.workspace.trigger("hover-link", {
            event: evt,
            source: VIEW_TYPE_SYMBOL_PEOPLE,
            hoverParent: this,
            targetEl: a,
            linktext: target,
            sourcePath: source,
        });
    }

    private hover(evt: MouseEvent, targetEl: HTMLElement, path: string) {
        this.app.workspace.trigger("hover-link", {
            event: evt,
            source: VIEW_TYPE_SYMBOL_PEOPLE,
            hoverParent: this,
            targetEl,
            linktext: path,
            sourcePath: "",
        });
    }
}
