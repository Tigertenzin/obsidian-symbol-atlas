import { Component, ItemView, Keymap, MarkdownRenderer, PaneType, UserEvent, ViewStateResult, WorkspaceLeaf, setIcon } from "obsidian";
import type SymbolAtlasPlugin from "../main";
import { SymbolEntry, getEmojiNames } from "./core";
import {
    JournalStats,
    Mention,
    SymbolStats,
    WEEKDAYS,
    dayNumber,
    formatShortDate,
    localToday,
    newestFirst,
    symbolKey,
    weekdayIndex,
} from "./stats";
import { daysAgo, graphemeCount, openNote, settingsLink, symbolForKey } from "./viewUtils";

export const VIEW_TYPE_SYMBOL_EXPLORER = "symbol-atlas-explorer";

type ExplorerSort = "mentions" | "logged" | "alpha" | "atlas";
type Usage = "all" | "used" | "unused";
type Layout = "cards" | "icons";

// Day groups rendered at a time; "Show more" adds another batch.
const PAGE_SIZE = 40;
// Below this width the mention list stacks under the symbol grid.
const WIDE_PX = 760;

interface Row extends Mention {
    key: string; // symbolKey of the symbol it's an entry for
}

interface Group {
    date: string | null;
    path: string; // the note (for dated groups: the first note that day)
    rows: Row[];
}

interface ExplorerState {
    symbol?: string;
    includeOther?: boolean;
    layout?: Layout;
    sort?: ExplorerSort;
}

// Browse the atlas like the journal dashboard: a grid of symbols on one side
// and, on the other, every entry for the chosen symbol (or for all of them),
// grouped by day, rendered as markdown and searchable.
export class SymbolExplorerView extends ItemView {
    plugin: SymbolAtlasPlugin;
    private selected = ""; // symbolKey, or "" for every symbol
    private symbolQuery = "";
    private entryQuery = "";
    private sort: ExplorerSort = "mentions";
    private usage: Usage = "all";
    private layout: Layout = "cards";
    private includeOther = false; // entries in notes that aren't daily notes
    private shown = PAGE_SIZE;
    private entriesRendered = false;

    private statusEl: HTMLElement;
    private gridEl: HTMLElement;
    private layoutToggle: HTMLElement;
    private detailEl: HTMLElement;
    private detailHeadEl: HTMLElement;
    private entryCountEl: HTMLElement;
    private entriesEl: HTMLElement;
    private otherCheckbox: HTMLInputElement;
    private sortSelect: HTMLSelectElement;
    // Owns the rendered markdown of the entry list; replaced on each render
    // so embeds and other render children are cleaned up.
    private renderScope: Component | null = null;
    // "All entries" for the current stats, built on first use.
    private allRows: { stats: JournalStats; include: boolean; rows: Row[] } | null = null;

    constructor(leaf: WorkspaceLeaf, plugin: SymbolAtlasPlugin) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType(): string {
        return VIEW_TYPE_SYMBOL_EXPLORER;
    }

    getDisplayText(): string {
        const s = this.selected ? symbolForKey(this.plugin, this.selected) : undefined;
        return s ? `${s.emoji} ${s.name}` : "Symbol explorer";
    }

    getIcon(): string {
        return "telescope";
    }

    getState(): Record<string, unknown> {
        const state: ExplorerState = {
            symbol: this.selected,
            includeOther: this.includeOther,
            layout: this.layout,
            sort: this.sort,
        };
        return { ...super.getState(), ...state };
    }

    async setState(state: unknown, result: ViewStateResult): Promise<void> {
        const s = (state ?? {}) as ExplorerState;
        if (typeof s.symbol === "string") this.select(s.symbol, false);
        if (typeof s.includeOther === "boolean") this.includeOther = s.includeOther;
        if (s.layout === "cards" || s.layout === "icons") this.layout = s.layout;
        if (s.sort && ["mentions", "logged", "alpha", "atlas"].includes(s.sort)) this.sort = s.sort;
        await super.setState(state, result);
        if (this.otherCheckbox) this.otherCheckbox.checked = this.includeOther;
        if (this.sortSelect) this.sortSelect.value = this.sort;
        this.refresh();
    }

    async onOpen() {
        const root = this.contentEl;
        root.empty();
        root.addClass("symbol-atlas-explorer-page");
        const page = root.createDiv({ cls: "symbol-atlas-explorer" });

        const header = page.createDiv({ cls: "symbol-atlas-page-header" });
        header.createEl("h2", { text: "Symbol explorer" });
        const tools = header.createDiv({ cls: "symbol-atlas-status" });
        this.statusEl = tools.createDiv({ cls: "symbol-atlas-meta" });
        const stats = tools.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Open stats" } });
        setIcon(stats, "bar-chart-3");
        stats.addEventListener("click", () => this.plugin.openStatsPage());

        const body = page.createDiv({ cls: "symbol-atlas-explorer-body" });

        // Left: the symbols.
        const left = body.createDiv({ cls: "symbol-atlas-explorer-col is-symbols" });
        const controls = left.createDiv({ cls: "symbol-atlas-controls" });
        const search = controls.createEl("input", {
            type: "search",
            cls: "symbol-atlas-search",
            attr: { placeholder: "Search symbols…", "aria-label": "Search symbols" },
        });
        search.addEventListener("input", () => {
            this.symbolQuery = search.value;
            this.renderGrid();
        });
        this.sortSelect = controls.createEl("select", {
            cls: "dropdown symbol-atlas-sort",
            attr: { "aria-label": "Sort symbols" },
        });
        const sorts: [ExplorerSort, string][] = [
            ["mentions", "Most entries"],
            ["logged", "Recently logged"],
            ["alpha", "A–Z"],
            ["atlas", "Atlas order"],
        ];
        for (const [value, label] of sorts) this.sortSelect.createEl("option", { value, text: label });
        this.sortSelect.value = this.sort;
        this.sortSelect.addEventListener("change", () => {
            this.sort = this.sortSelect.value as ExplorerSort;
            this.renderGrid();
            this.app.workspace.requestSaveLayout();
        });
        this.layoutToggle = controls.createDiv({ cls: "clickable-icon" });
        this.layoutToggle.addEventListener("click", () => {
            this.layout = this.layout === "cards" ? "icons" : "cards";
            this.renderGrid();
            this.app.workspace.requestSaveLayout();
        });

        const usage = left.createDiv({ cls: "symbol-atlas-segmented", attr: { role: "group", "aria-label": "Usage" } });
        const usages: [Usage, string][] = [
            ["all", "All"],
            ["used", "Used"],
            ["unused", "Unused"],
        ];
        for (const [value, label] of usages) {
            const btn = usage.createEl("button", { text: label, attr: { "data-usage": value } });
            btn.toggleClass("is-active", value === this.usage);
            btn.addEventListener("click", () => {
                this.usage = value;
                usage.querySelectorAll("button").forEach((b) => b.toggleClass("is-active", b === btn));
                this.renderGrid();
            });
        }
        this.gridEl = left.createDiv();

        // Right: entries for the selected symbol, or for all of them.
        this.detailEl = body.createDiv({ cls: "symbol-atlas-explorer-col is-entries" });
        this.detailHeadEl = this.detailEl.createDiv({ cls: "symbol-atlas-detail-head" });
        const filter = this.detailEl.createDiv({ cls: "symbol-atlas-controls" });
        const entrySearch = filter.createEl("input", {
            type: "search",
            cls: "symbol-atlas-search",
            attr: { placeholder: "Search entries…", "aria-label": "Search entry text" },
        });
        entrySearch.addEventListener("input", () => {
            this.entryQuery = entrySearch.value;
            this.shown = PAGE_SIZE;
            this.renderEntries();
        });
        const other = filter.createEl("label", {
            cls: "symbol-atlas-check",
            attr: { "aria-label": "Also show entries in notes that aren't daily notes" },
        });
        this.otherCheckbox = other.createEl("input", { type: "checkbox" });
        this.otherCheckbox.checked = this.includeOther;
        other.appendText("Other notes");
        this.otherCheckbox.addEventListener("change", () => {
            this.includeOther = this.otherCheckbox.checked;
            this.shown = PAGE_SIZE;
            this.renderGrid();
            this.renderEntries();
            this.app.workspace.requestSaveLayout();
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

    // Called whenever the index or settings change.
    refresh() {
        if (!this.gridEl) return;
        // A symbol removed from the atlas can't stay selected.
        if (this.selected && !symbolForKey(this.plugin, this.selected)) this.select("", false);
        this.renderStatus();
        this.renderGrid();
        // While the index is (re)building it reports progress every few
        // dozen notes; re-rendering every entry each time would be wasteful.
        if (this.plugin.index.building && this.entriesRendered) return;
        // Keep the reader's place: re-rendering briefly empties the list.
        const scrollers = [this.detailEl, this.contentEl];
        const tops = scrollers.map((e) => e.scrollTop);
        const restore = () => scrollers.forEach((e, i) => (e.scrollTop = tops[i]));
        this.renderEntries().then(restore);
        restore();
    }

    // Selects a symbol ("" for all) and shows its entries.
    select(key: string, scroll = true) {
        if (key === this.selected) return;
        this.selected = key;
        this.shown = PAGE_SIZE;
        if (!this.gridEl) return;
        this.renderGrid();
        this.renderEntries();
        // Updates the tab title and saves the selection with the workspace.
        (this.leaf as any).updateHeader?.();
        this.app.workspace.requestSaveLayout();
        if (scroll && key && this.contentEl.clientWidth < WIDE_PX) {
            this.detailEl.scrollIntoView({ block: "start", behavior: "smooth" });
        }
    }

    // ---------------------------------------------------------------------
    // Data
    // ---------------------------------------------------------------------

    private count(st: SymbolStats | undefined): number {
        if (!st) return 0;
        return st.entries.length + (this.includeOther ? st.undated.length : 0);
    }

    private rowsFor(stats: JournalStats): Row[] {
        if (this.selected) {
            const st = stats.bySymbol.get(this.selected);
            if (!st) return [];
            const rows: Row[] = st.entries.map((e) => ({ ...e, key: this.selected }));
            if (this.includeOther) for (const m of st.undated) rows.push({ ...m, key: this.selected });
            return rows;
        }
        const cached = this.allRows;
        if (cached && cached.stats === stats && cached.include === this.includeOther) return cached.rows;
        const rows: Row[] = [];
        for (const [key, st] of stats.bySymbol) {
            for (const e of st.entries) rows.push({ ...e, key });
            if (this.includeOther) for (const m of st.undated) rows.push({ ...m, key });
        }
        rows.sort(newestFirst);
        this.allRows = { stats, include: this.includeOther, rows };
        return rows;
    }

    // ---------------------------------------------------------------------
    // Header and symbol grid
    // ---------------------------------------------------------------------

    private renderStatus() {
        const { index, settings } = this.plugin;
        const stats = this.plugin.getStats();
        if (index.building) {
            this.statusEl.setText(`Indexing notes… ${index.progress.done}/${index.progress.total}`);
            return;
        }
        if (!index.ready) {
            this.statusEl.setText("Loading index…");
            return;
        }
        let entries = 0;
        for (const st of stats.bySymbol.values()) entries += st.entries.length;
        const days = [...stats.daySymbols.keys()].length;
        this.statusEl.setText(
            `${settings.symbols.length} symbols · ${entries.toLocaleString()} entries on ${days.toLocaleString()} days`
        );
    }

    private renderGrid() {
        const el = this.gridEl;
        el.empty();
        setIcon(this.layoutToggle, this.layout === "cards" ? "layout-grid" : "layout-list");
        this.layoutToggle.setAttribute("aria-label", this.layout === "cards" ? "Show icons only" : "Show cards");

        const stats = this.plugin.getStats();
        const st = (s: SymbolEntry) => stats.bySymbol.get(symbolKey(s.emoji));
        const q = this.symbolQuery.trim().toLowerCase();
        let items = this.plugin.settings.symbols.map((s, order) => ({ s, order, n: this.count(st(s)) }));
        if (q) {
            items = items.filter(({ s }) =>
                `${s.emoji} ${s.name} ${s.subtitle ?? ""} ${getEmojiNames(s.emoji)}`.toLowerCase().includes(q)
            );
        }
        if (this.usage === "used") items = items.filter((x) => x.n > 0);
        else if (this.usage === "unused") items = items.filter((x) => x.n === 0);
        const byName = (a: { s: SymbolEntry }, b: { s: SymbolEntry }) => a.s.name.localeCompare(b.s.name);
        const last = (s: SymbolEntry) => {
            const d = st(s)?.lastDate;
            return d ? dayNumber(d) : 0;
        };
        switch (this.sort) {
            case "mentions":
                items.sort((a, b) => b.n - a.n || byName(a, b));
                break;
            case "logged":
                items.sort((a, b) => last(b.s) - last(a.s) || byName(a, b));
                break;
            case "alpha":
                items.sort(byName);
                break;
            default:
                items.sort((a, b) => a.order - b.order);
        }

        if (items.length === 0) {
            el.className = "";
            el.createDiv({
                cls: "symbol-atlas-empty",
                text: this.plugin.settings.symbols.length ? "No symbols match." : "No symbols yet.",
            });
            return;
        }

        const today = localToday();
        el.className = this.layout === "cards" ? "symbol-atlas-xcards" : "symbol-atlas-grid";
        for (const { s, n } of items) {
            const key = symbolKey(s.emoji);
            const active = key === this.selected;
            const label = `${s.emoji} ${s.name}: ${n} ${n === 1 ? "entry" : "entries"}`;
            let item: HTMLElement;
            if (this.layout === "icons") {
                item = el.createEl("button", {
                    cls: "symbol-atlas-grid-btn symbol-atlas-icon-btn",
                    attr: { "aria-label": label, "aria-pressed": String(active) },
                });
                item.createSpan({ text: s.emoji });
                item.createSpan({ cls: "symbol-atlas-chip-count", text: String(n) });
                if (graphemeCount(s.emoji) > 1) item.addClass("is-multi");
            } else {
                item = el.createEl("button", {
                    cls: "symbol-atlas-xcard",
                    attr: { "aria-pressed": String(active), "aria-label": label },
                });
                item.createSpan({ cls: "symbol-atlas-emoji", text: s.emoji });
                const text = item.createDiv({ cls: "symbol-atlas-text" });
                text.createDiv({ cls: "symbol-atlas-name", text: s.name });
                const lastDate = st(s)?.lastDate;
                text.createDiv({
                    cls: "symbol-atlas-meta",
                    text: lastDate ? `last ${daysAgo(lastDate, today)}` : n > 0 ? "not in daily notes" : "never logged",
                });
                item.createSpan({ cls: "symbol-atlas-xcard-count", text: n.toLocaleString() });
            }
            item.toggleClass("is-active", active);
            item.addEventListener("click", () => this.select(active ? "" : key));
        }
    }

    // ---------------------------------------------------------------------
    // Entry list
    // ---------------------------------------------------------------------

    // Resolves once every entry's markdown has rendered.
    private renderEntries(): Promise<unknown> {
        this.entriesRendered = true;
        const stats = this.plugin.getStats();
        const today = localToday();
        this.renderDetailHead(stats, today);

        this.renderScope?.unload();
        this.renderScope = new Component();
        this.renderScope.load();
        const el = this.entriesEl;
        el.empty();

        const all = this.rowsFor(stats);
        const q = this.entryQuery.trim().toLowerCase();
        const rows = q ? all.filter((r) => this.matches(r, q)) : all;

        const noun = (n: number) => `${n.toLocaleString()} ${n === 1 ? "entry" : "entries"}`;
        this.entryCountEl.setText(q ? `${noun(rows.length)} of ${all.length.toLocaleString()} match` : "");
        this.entryCountEl.toggle(!!q);

        if (rows.length === 0) {
            this.renderEmpty(el, stats, q);
            return Promise.resolve();
        }

        const groups = groupRows(rows);
        const rendering: Promise<unknown>[] = [];
        for (const g of groups.slice(0, this.shown)) this.renderGroup(el, g, today, q, rendering);
        if (groups.length > this.shown) {
            const more = el.createEl("button", {
                cls: "symbol-atlas-more",
                text: `Show more (${(groups.length - this.shown).toLocaleString()} more ${
                    groups.length - this.shown === 1 ? "day" : "days"
                })`,
            });
            more.addEventListener("click", () => {
                this.shown += PAGE_SIZE;
                this.renderEntries();
            });
        }
        return Promise.all(rendering);
    }

    private matches(r: Row, q: string): boolean {
        if (r.text.toLowerCase().includes(q)) return true;
        // In "all entries", the symbol's own name counts too.
        if (!this.selected) {
            const s = symbolForKey(this.plugin, r.key);
            if (s && s.name.toLowerCase().includes(q)) return true;
        }
        return false;
    }

    private renderDetailHead(stats: JournalStats, today: string) {
        const el = this.detailHeadEl;
        el.empty();
        const s = this.selected ? symbolForKey(this.plugin, this.selected) : undefined;
        const st = s ? stats.bySymbol.get(this.selected) : undefined;
        const title = el.createDiv({ cls: "symbol-atlas-detail-title" });
        if (s) {
            title.createSpan({ cls: "symbol-atlas-emoji", text: s.emoji });
            const text = title.createDiv({ cls: "symbol-atlas-text" });
            text.createDiv({ cls: "symbol-atlas-name", text: s.name });
            if (s.subtitle) text.createDiv({ cls: "symbol-atlas-subtitle", text: s.subtitle });
            const close = title.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Show all symbols' entries" } });
            setIcon(close, "x");
            close.addEventListener("click", () => this.select(""));
        } else {
            const text = title.createDiv({ cls: "symbol-atlas-text" });
            text.createDiv({ cls: "symbol-atlas-name", text: "All entries" });
            text.createDiv({ cls: "symbol-atlas-subtitle", text: "Pick a symbol to see only its entries." });
        }

        const facts: string[] = [];
        if (st) {
            facts.push(`${st.entries.length.toLocaleString()} ${st.entries.length === 1 ? "entry" : "entries"}`);
            facts.push(`${st.days.size.toLocaleString()} ${st.days.size === 1 ? "day" : "days"}`);
            if (st.entries.length > 0) {
                const first = st.entries[st.entries.length - 1].date;
                facts.push(`since ${formatShortDate(first, today)}`);
            }
            if (st.lastDate) facts.push(`last ${daysAgo(st.lastDate, today)}`);
            if (st.undated.length > 0) {
                facts.push(`${st.undated.length.toLocaleString()} in other notes${this.includeOther ? "" : " (hidden)"}`);
            }
            if (s?.useCount) facts.push(`inserted ${s.useCount}×`);
        }
        if (facts.length > 0) el.createDiv({ cls: "symbol-atlas-meta", text: facts.join(" · ") });
    }

    private renderEmpty(el: HTMLElement, stats: JournalStats, q: string) {
        const box = el.createDiv({ cls: "symbol-atlas-empty" });
        if (q) {
            box.setText("No entries match.");
            return;
        }
        if (!this.plugin.index.ready) {
            box.setText("Indexing notes…");
            return;
        }
        const { settings } = this.plugin;
        if (stats.journalDates.size === 0) {
            const where = settings.journalFolder ? `in "${settings.journalFolder}"` : "in your vault";
            box.appendText(`No daily notes ${where} match "${settings.journalDateFormat}". `);
            settingsLink(this.plugin, box, "Set up your journal in settings.");
            return;
        }
        const st = this.selected ? stats.bySymbol.get(this.selected) : undefined;
        if (st && !this.includeOther && st.undated.length > 0) {
            box.setText('Not logged in any daily note. Tick "Other notes" to see where it appears.');
            return;
        }
        box.setText(this.selected ? "Not logged yet." : "No entries yet.");
    }

    private renderGroup(parent: HTMLElement, g: Group, today: string, q: string, rendering: Promise<unknown>[]) {
        const group = parent.createDiv({ cls: "symbol-atlas-day" });
        const head = group.createDiv({ cls: "symbol-atlas-day-head" });
        const noteName = g.path.replace(/\.md$/i, "").split("/").pop() ?? g.path;
        const link = head.createEl("a", {
            cls: "symbol-atlas-day-link",
            text: g.date ? formatShortDate(g.date, today) : noteName,
            href: "#",
            attr: { "aria-label": `Open ${g.path.replace(/\.md$/i, "")}`, "data-tooltip-position": "top" },
        });
        link.addEventListener("click", (evt) => {
            evt.preventDefault();
            openNote(this.app, g.path, g.rows[0].line, paneFor(evt));
        });
        link.addEventListener("mouseover", (evt) => this.hoverNote(evt, link, g.path, g.rows[0].line));
        if (g.date) {
            head.createSpan({ cls: "symbol-atlas-meta", text: WEEKDAYS[weekdayIndex(g.date)] });
            const ago = dayNumber(today) - dayNumber(g.date);
            if (ago >= 0 && ago < 7) head.createSpan({ cls: "symbol-atlas-meta", text: `· ${daysAgo(g.date, today)}` });
        }

        for (const r of g.rows) {
            const item = group.createDiv({ cls: "symbol-atlas-mention" });
            if (!this.selected) {
                const s = symbolForKey(this.plugin, r.key);
                const badge = item.createEl("button", {
                    cls: "symbol-atlas-mention-symbol clickable-icon",
                    text: s?.emoji ?? r.key,
                    attr: { "aria-label": s ? `Show only ${s.name}` : r.key },
                });
                badge.addEventListener("click", () => this.select(r.key));
            }
            const body = item.createDiv({ cls: "symbol-atlas-mention-body markdown-rendered" });
            body.dataset.path = r.path;
            if (r.text) {
                rendering.push(
                    MarkdownRenderer.render(this.app, r.text, body, r.path, this.renderScope!).then(() => {
                        if (q) highlight(body, q);
                    })
                );
            } else {
                body.createSpan({ cls: "symbol-atlas-meta", text: "—" });
            }
            // Dated groups can mix notes; undated ones are a single note.
            const jump = item.createDiv({
                cls: "clickable-icon symbol-atlas-mention-open",
                attr: { "aria-label": g.date && r.path !== g.path ? `Open in ${r.path.replace(/\.md$/i, "")}` : "Open at this line" },
            });
            setIcon(jump, "arrow-up-right");
            jump.addEventListener("click", (evt) => openNote(this.app, r.path, r.line, paneFor(evt)));
        }
    }

    // Links inside rendered entries: open internal links in a new tab (this
    // view is a tab itself, so replacing it would lose your place).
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
            source: VIEW_TYPE_SYMBOL_EXPLORER,
            hoverParent: this,
            targetEl: a,
            linktext: target,
            sourcePath: source,
        });
    }

    private hoverNote(evt: MouseEvent, targetEl: HTMLElement, path: string, line: number) {
        this.app.workspace.trigger("hover-link", {
            event: evt,
            source: VIEW_TYPE_SYMBOL_EXPLORER,
            hoverParent: this,
            targetEl,
            linktext: path,
            sourcePath: "",
            state: { scroll: line },
        });
    }
}

// Dated rows (already newest first) become one group per day; undated rows
// one group per note, after them.
function groupRows(rows: Row[]): Group[] {
    const groups: Group[] = [];
    const byKey = new Map<string, Group>();
    for (const r of rows) {
        const id = r.date ?? `\u0000${r.path}`;
        let g = byKey.get(id);
        if (!g) {
            g = { date: r.date, path: r.path, rows: [] };
            byKey.set(id, g);
            groups.push(g);
        }
        g.rows.push(r);
    }
    const dated = groups.filter((g) => g.date);
    const undated = groups.filter((g) => !g.date).sort((a, b) => a.path.localeCompare(b.path));
    return [...dated, ...undated];
}

// Where to open a note from this tab: a new tab, unless a modifier asks for
// a split or window. Opening in place would replace the explorer.
function paneFor(evt: UserEvent): PaneType {
    const pane = Keymap.isModEvent(evt);
    return typeof pane === "string" ? pane : "tab";
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Wraps every case-insensitive match of `q` in the rendered text in <mark>.
function highlight(el: HTMLElement, q: string) {
    const re = new RegExp(escapeRe(q), "gi");
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
        const text = node.data;
        re.lastIndex = 0;
        if (!re.test(text)) continue;
        re.lastIndex = 0;
        const frag = document.createDocumentFragment();
        let last = 0;
        for (let m = re.exec(text); m; m = re.exec(text)) {
            frag.append(text.slice(last, m.index));
            const mark = document.createElement("mark");
            mark.className = "symbol-atlas-match";
            mark.textContent = m[0];
            frag.append(mark);
            last = m.index + m[0].length;
        }
        frag.append(text.slice(last));
        node.replaceWith(frag);
    }
}
