import {
    AbstractInputSuggest,
    App,
    Editor,
    EventRef,
    FuzzyMatch,
    FuzzySuggestModal,
    MarkdownView,
    Modal,
    Notice,
    PaneType,
    Plugin,
    PluginSettingTab,
    Setting,
    TFile,
    TextComponent,
    TFolder,
    WorkspaceLeaf,
    normalizePath,
} from "obsidian";
import {
    DEFAULT_SYMBOLS,
    SymbolEntry,
    extractSection,
    generateId,
    getEmojiNames,
    headingMatches,
    mergeParsedSymbols,
    parseImportedSymbols,
    parseSymbolsFromLines,
    resolveNotePath,
    samePath,
} from "./src/core";
import { SymbolExplorerView, VIEW_TYPE_SYMBOL_EXPLORER } from "./src/explorerView";
import { SymbolIndex } from "./src/indexer";
import { activeEntryDate, adjacentEntry, newEntriesAreRecognized, newEntryPath, openEntry } from "./src/journal";
import { DEFAULT_MOOD_VALUES, MentalStats, MoodValue, aggregateMental, moodIconPath, moodValues } from "./src/mental";
import { SymbolMentalView, VIEW_TYPE_SYMBOL_MENTAL } from "./src/mentalView";
import { PeopleStats } from "./src/people";
import { buildPeople, iconOf, inPeopleFolder } from "./src/peopleData";
import { SymbolPeopleView, VIEW_TYPE_SYMBOL_PEOPLE } from "./src/peopleView";
import { JournalStats, aggregate, compileDateFormat, journalDater, localToday } from "./src/stats";
import { SymbolAtlasStatsView, VIEW_TYPE_SYMBOL_STATS } from "./src/statsView";
import { SidebarLayout, SymbolAtlasView, VIEW_TYPE_SYMBOL_ATLAS } from "./src/view";

type SortMode = "recent" | "alpha";
export type SettingsTabId = "symbols" | "sidebar" | "journal" | "people" | "mental" | "stats";
const SETTINGS_TABS: [SettingsTabId, string][] = [
    ["symbols", "Symbols"],
    ["sidebar", "Sidebar & calendar"],
    ["journal", "Journal"],
    ["people", "People"],
    ["mental", "Mental"],
    ["stats", "Stats page"],
];
type SymbolSource = "manual" | "note";

interface SymbolAtlasSettings {
    symbols: SymbolEntry[];
    sortMode: SortMode;
    symbolSuffix: string;
    symbolSource: SymbolSource;
    noteSourcePath: string;
    noteSourceHeading: string;
    noteSourceLastSynced?: number;
    sidebarShowSubtitles: boolean; // default for the sidebar's eye toggle
    sidebarLayout: SidebarLayout; // default for the sidebar's list/grid toggle
    sidebarOverview: boolean; // totals + "today" at the top of the sidebar
    sidebarSummary: boolean; // one short stats line under each symbol
    journalFolder: string; // "" = whole vault
    journalDateFormat: string; // moment-style, e.g. "[Journal] YYYY-MM-DD ddd"
    journalNewFolder: string; // where new entries are created; "" = journalFolder
    journalTemplate: string; // note used as the template for new entries; "" = empty note
    journalConfirmCreate: boolean; // ask before creating an entry from the calendar
    calendarWeekStart: "monday" | "sunday";
    calendarDots: "symbols" | "words"; // what each calendar dot stands for
    calendarWordsPerDot: number;
    sidebarCalendar: boolean; // month calendar at the top of the sidebar
    // People page. Turning it off keeps the rest of these settings.
    peopleEnabled: boolean;
    peopleProperty: string; // frontmatter list of people, e.g. PersonalConnections
    peopleFolder: string; // where people notes live; "" = only notes linked from the property
    peopleMarker: string; // symbols that start a "people" paragraph, separated by spaces, main one first, e.g. "🌐 🍻"
    peopleIconProperty: string; // frontmatter property naming a person's icon
    peopleIconPath: string; // image path with {icon}, e.g. "Icons/{icon}_normal.png"
    peopleTypePrefix: string; // tag prefix for person types, e.g. "person/"
    // Mental page (state of mind). Turning it off keeps the rest of these settings.
    mentalEnabled: boolean;
    moodProperty: string; // frontmatter list of the day's moods, e.g. stateOfMind
    moodBaseline: number; // a day's score before its moods' points
    moodValues: MoodValue[]; // each mood's points
    moodIconPath: string; // image path with {mood}, e.g. "Icons/{mood}.png"
    symbolStats: SymbolStatToggles;
    recentEntriesCount: number;
    journalStats: JournalStatToggles;
    upkeep: UpkeepToggles;
    dormantDays: number;
}

// What's shown on each symbol's card on the stats page.
export interface SymbolStatToggles {
    inserted: boolean; // picker/sidebar insert count + last insert
    vaultCount: boolean; // occurrences across all notes
    lastLogged: boolean; // newest daily note containing it
    frequency: boolean; // days in the last 30 + 8-week bars
    streaks: boolean;
    weekday: boolean; // weekday it leans towards
    recentEntries: boolean;
}

// Whole-journal panels on the stats page.
export interface JournalStatToggles {
    overview: boolean; // the four totals
    top: boolean; // most-inserted / most-logged chips
    heatmap: boolean;
    trend: boolean; // last 30 days vs the 30 before
    coverage: boolean;
    together: boolean; // symbols logged on the same days
}

export interface UpkeepToggles {
    untracked: boolean;
    dormant: boolean;
}

const DEFAULT_SETTINGS: SymbolAtlasSettings = {
    symbols: DEFAULT_SYMBOLS,
    sortMode: "recent",
    symbolSuffix: "",
    symbolSource: "manual",
    noteSourcePath: "",
    noteSourceHeading: "",
    sidebarShowSubtitles: true,
    sidebarLayout: "list",
    sidebarOverview: true,
    sidebarSummary: true,
    journalFolder: "",
    journalDateFormat: "YYYY-MM-DD",
    journalNewFolder: "",
    journalTemplate: "",
    journalConfirmCreate: true,
    calendarWeekStart: "monday",
    calendarDots: "symbols",
    calendarWordsPerDot: 250,
    sidebarCalendar: true,
    peopleEnabled: false,
    peopleProperty: "PersonalConnections",
    peopleFolder: "",
    peopleMarker: "🌐",
    peopleIconProperty: "pmd_Icon",
    peopleIconPath: "",
    peopleTypePrefix: "person/",
    mentalEnabled: false,
    moodProperty: "stateOfMind",
    moodBaseline: 5,
    moodValues: DEFAULT_MOOD_VALUES,
    moodIconPath: "",
    symbolStats: {
        inserted: true,
        vaultCount: true,
        lastLogged: true,
        frequency: true,
        streaks: true,
        weekday: false,
        recentEntries: false,
    },
    recentEntriesCount: 3,
    journalStats: {
        overview: true,
        top: true,
        heatmap: true,
        trend: true,
        coverage: true,
        together: false,
    },
    upkeep: {
        untracked: true,
        dormant: true,
    },
    dormantDays: 60,
};

// How long the startup sync waits for the source note to show up in the
// vault index before giving up and reporting it missing. Mobile vaults
// (especially iCloud-backed ones) can take a while to finish indexing.
const STARTUP_SYNC_TIMEOUT_MS = 30_000;

export default class SymbolAtlasPlugin extends Plugin {
    settings: SymbolAtlasSettings;
    index: SymbolIndex;
    private statsCache: JournalStats | null = null;
    private peopleCache: PeopleStats | null = null;
    private mentalCache: MentalStats | null = null;
    private settingTab: SymbolAtlasSettingTab;
    private rebuildTimer: number | null = null;
    private syncDebounceTimer: number | null = null;
    private syncInFlight = false;
    private syncQueued = false;

    async onload() {
        await this.loadSettings();
        this.index = new SymbolIndex(this);

        this.registerView(
            VIEW_TYPE_SYMBOL_ATLAS,
            (leaf) => new SymbolAtlasView(leaf, this)
        );
        this.registerView(
            VIEW_TYPE_SYMBOL_STATS,
            (leaf) => new SymbolAtlasStatsView(leaf, this)
        );
        this.registerView(
            VIEW_TYPE_SYMBOL_EXPLORER,
            (leaf) => new SymbolExplorerView(leaf, this)
        );
        // Lets Page preview show hovered links in the explorer's entries
        // and hovered days in the sidebar calendar.
        this.registerHoverLinkSource(VIEW_TYPE_SYMBOL_EXPLORER, {
            display: "Symbol explorer",
            defaultMod: true,
        });
        this.registerView(
            VIEW_TYPE_SYMBOL_PEOPLE,
            (leaf) => new SymbolPeopleView(leaf, this)
        );
        this.registerHoverLinkSource(VIEW_TYPE_SYMBOL_PEOPLE, {
            display: "Daily Journal Atlas people",
            defaultMod: true,
        });
        this.registerView(
            VIEW_TYPE_SYMBOL_MENTAL,
            (leaf) => new SymbolMentalView(leaf, this)
        );
        this.registerHoverLinkSource(VIEW_TYPE_SYMBOL_ATLAS, {
            display: "Daily Journal Atlas calendar",
            defaultMod: true,
        });

        // Fires only once the note's cache is actually up to date (unlike
        // vault "modify", which fires before the async re-index finishes).
        this.registerEvent(
            this.app.metadataCache.on("changed", (file, data) => {
                this.index.noteChanged(file, data);
                if (this.settings.symbolSource !== "note") return;
                if (!samePath(file.path, this.settings.noteSourcePath)) return;
                if (this.syncDebounceTimer !== null) {
                    window.clearTimeout(this.syncDebounceTimer);
                }
                this.syncDebounceTimer = window.setTimeout(() => {
                    this.syncDebounceTimer = null;
                    this.syncFromNote({ silent: true });
                }, 500);
            })
        );

        // Keep the configured path pointed at the note if it gets moved/renamed.
        this.registerEvent(
            this.app.vault.on("rename", (file, oldPath) => {
                this.index.noteRenamed(oldPath, file.path);
                if (!samePath(this.settings.noteSourcePath, oldPath)) return;
                this.settings.noteSourcePath = file.path;
                this.saveSettings();
            })
        );

        // Deferred until the workspace is ready: during onload() — on mobile
        // in particular — the vault's file list and metadata cache are often
        // still being populated, so looking the note up then reports it
        // "not found" even though it exists.
        this.registerEvent(
            this.app.vault.on("delete", (file) => this.index.noteDeleted(file.path))
        );

        this.app.workspace.onLayoutReady(() => {
            // Load the saved index, then catch up on anything edited since.
            this.index.load().then(() => this.index.build());
            if (this.settings.symbolSource === "note") {
                // Not awaited: every syncFromNote() error path Notices and
                // returns rather than throwing.
                this.startupSync();
            }
        });

        this.addCommand({
            id: "open-symbol-atlas-picker",
            name: "Open symbol picker",
            icon: "smile-plus",
            editorCallback: (editor: Editor) => {
                new SymbolPickerModal(this.app, this, editor).open();
            },
            hotkeys: [
                {
                    modifiers: ["Mod", "Shift"],
                    key: "e",
                },
            ],
        });

        this.addCommand({
            id: "open-symbol-atlas-sidebar",
            name: "Open sidebar",
            icon: "map",
            callback: () => this.activateView(),
        });

        this.addCommand({
            id: "open-symbol-atlas-stats",
            name: "Open symbol stats",
            icon: "bar-chart-3",
            callback: () => this.openStatsPage(),
        });

        this.addCommand({
            id: "open-today-journal-entry",
            name: "Open today's journal entry",
            icon: "calendar-check",
            callback: () => this.openJournal(localToday()),
        });

        this.addCommand({
            id: "open-previous-journal-entry",
            name: "Open previous journal entry",
            icon: "arrow-left",
            checkCallback: (checking) => this.stepJournal(-1, checking),
        });

        this.addCommand({
            id: "open-next-journal-entry",
            name: "Open next journal entry",
            icon: "arrow-right",
            checkCallback: (checking) => this.stepJournal(1, checking),
        });

        this.addCommand({
            id: "open-symbol-atlas-explorer",
            name: "Open Symbol explorer",
            icon: "telescope",
            callback: () => this.openExplorer(),
        });

        this.addCommand({
            id: "open-symbol-atlas-people",
            name: "Open people",
            icon: "users",
            checkCallback: (checking) => {
                if (!this.settings.peopleEnabled) return false;
                if (!checking) this.openPeople();
                return true;
            },
        });

        this.addCommand({
            id: "open-symbol-atlas-mental",
            name: "Open mental",
            icon: "brain",
            checkCallback: (checking) => {
                if (!this.settings.mentalEnabled) return false;
                if (!checking) this.openMental();
                return true;
            },
        });

        this.addCommand({
            id: "sync-symbol-atlas-from-note",
            name: "Sync symbols from source note",
            icon: "refresh-cw",
            checkCallback: (checking) => {
                if (this.settings.symbolSource !== "note") return false;
                if (!checking) this.syncFromNote();
                return true;
            },
        });

        this.addRibbonIcon("map", "Open Daily Journal Atlas", () => this.activateView());

        this.settingTab = new SymbolAtlasSettingTab(this.app, this);
        this.addSettingTab(this.settingTab);
    }

    onunload() {
        if (this.syncDebounceTimer !== null) {
            window.clearTimeout(this.syncDebounceTimer);
        }
        if (this.rebuildTimer !== null) {
            window.clearTimeout(this.rebuildTimer);
        }
        this.index.dispose();
    }

    async loadSettings() {
        const loaded = await this.loadData();
        const merged: SymbolAtlasSettings = Object.assign({}, DEFAULT_SETTINGS, loaded);
        // Clone so we never hold a live reference into the shared
        // DEFAULT_SYMBOLS module-level objects.
        merged.symbols = (Array.isArray(merged.symbols) ? merged.symbols : DEFAULT_SYMBOLS).map(
            (s) => ({ ...s })
        );
        merged.moodValues = (Array.isArray(merged.moodValues) ? merged.moodValues : DEFAULT_MOOD_VALUES).map((v) => ({
            name: String(v.name ?? ""),
            value: Number(v.value) || 0,
        }));
        if (!Number.isFinite(merged.moodBaseline)) merged.moodBaseline = DEFAULT_SETTINGS.moodBaseline;
        // Nested groups are merged key by key so a toggle added in a later
        // version gets its default instead of disappearing.
        merged.symbolStats = { ...DEFAULT_SETTINGS.symbolStats, ...loaded?.symbolStats };
        merged.journalStats = { ...DEFAULT_SETTINGS.journalStats, ...loaded?.journalStats };
        merged.upkeep = { ...DEFAULT_SETTINGS.upkeep, ...loaded?.upkeep };
        this.settings = merged;

        // Backfill ids for any entry saved before this field existed
        // (v1.1 and earlier). Idempotent: an entry that already has an id
        // is never touched again, so this is safe to run on every load.
        let didMigrate = false;
        for (const entry of this.settings.symbols) {
            if (!entry.id || typeof entry.id !== "string") {
                entry.id = generateId();
                didMigrate = true;
            }
        }
        if (didMigrate) {
            try {
                await this.saveSettings();
            } catch (e) {
                // Non-fatal: ids still exist in memory for this session,
                // and the migration simply retries on next load. Must not
                // throw here — onload() awaits loadSettings() before it
                // registers the command and settings tab.
                console.error("Daily Journal Atlas: failed to persist id migration", e);
            }
        }
    }

    async saveSettings() {
        await this.saveData(this.settings);
        this.statsCache = null;
        this.peopleCache = null;
        this.mentalCache = null;
        // Entries are found by their suffix, so a new suffix means re-reading
        // notes. Debounced: this runs on every keystroke in that setting.
        if (this.index?.ready && this.settings.symbolSuffix.trim() !== this.index.indexedSuffix) {
            if (this.rebuildTimer !== null) window.clearTimeout(this.rebuildTimer);
            this.rebuildTimer = window.setTimeout(() => {
                this.rebuildTimer = null;
                this.index.build();
            }, 1500);
        }
        this.refreshViews();
    }

    onIndexUpdated() {
        this.statsCache = null;
        this.peopleCache = null;
        this.mentalCache = null;
        this.refreshViews();
    }

    // Who you connected with on each journal day (see src/people.ts),
    // recomputed only after the index or the settings change.
    getPeople(): PeopleStats {
        if (!this.peopleCache) this.peopleCache = buildPeople(this);
        return this.peopleCache;
    }

    // Each journal day's state of mind (see src/mental.ts), recomputed only
    // after the index or the settings change.
    getMental(): MentalStats {
        if (!this.mentalCache) {
            const { settings } = this;
            const dateOf = journalDater(settings.journalFolder, settings.journalDateFormat);
            const property = settings.moodProperty.trim();
            const notes = [];
            for (const note of this.index.entries()) {
                const date = dateOf(note.path);
                if (!date) continue;
                const fm = property ? this.app.metadataCache.getCache(note.path)?.frontmatter : undefined;
                notes.push({ date, path: note.path, moods: moodValues(fm?.[property]) });
            }
            this.mentalCache = aggregateMental(notes, settings.moodValues, settings.moodBaseline);
        }
        return this.mentalCache;
    }

    // Journal statistics over the current index, recomputed only after the
    // index or the settings change. The source note is left out: it lists
    // every symbol by definition.
    getStats(): JournalStats {
        if (!this.statsCache) {
            const source = this.settings.symbolSource === "note" ? this.settings.noteSourcePath : "";
            const notes = this.index.entries().filter((n) => !source || !samePath(n.path, source));
            this.statsCache = aggregate(
                notes,
                this.settings.symbols,
                journalDater(this.settings.journalFolder, this.settings.journalDateFormat)
            );
        }
        return this.statsCache;
    }

    rebuildIndex() {
        return this.index.build({ force: true });
    }

    // From the sidebar's "untracked symbols": add one to the atlas. In note
    // mode the note is the source of truth, so open it instead.
    addSymbolFromToken(token: string) {
        if (this.settings.symbolSource === "note") {
            const file = this.resolveSourceFile();
            if (file) this.app.workspace.getLeaf(false).openFile(file);
            new Notice(`Add "${token}${this.settings.symbolSuffix.trim()} <descriptor>" under "${this.settings.noteSourceHeading}" to track it.`);
            return;
        }
        const draft: SymbolEntry = { id: generateId(), emoji: token, name: "" };
        new SymbolEditModal(this.app, draft, async (result) => {
            const entry: SymbolEntry = { id: draft.id, emoji: result.emoji, name: result.name };
            if (result.subtitle) entry.subtitle = result.subtitle;
            this.settings.symbols.push(entry);
            await this.saveSettings();
            new Notice(`Added ${entry.emoji} (${entry.name})`);
        }, "Add symbol").open();
    }

    refreshViews() {
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_ATLAS)) {
            if (leaf.view instanceof SymbolAtlasView) leaf.view.refresh();
        }
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_STATS)) {
            if (leaf.view instanceof SymbolAtlasStatsView) leaf.view.refresh();
        }
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_EXPLORER)) {
            if (leaf.view instanceof SymbolExplorerView) leaf.view.refresh();
        }
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_PEOPLE)) {
            if (leaf.view instanceof SymbolPeopleView) leaf.view.refresh();
        }
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_MENTAL)) {
            if (leaf.view instanceof SymbolMentalView) leaf.view.refresh();
        }
    }

    // Opens the stats page as a tab in the main area, reusing an open one.
    async openStatsPage() {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_STATS)[0];
        if (!leaf) {
            leaf = workspace.getLeaf("tab");
            await leaf.setViewState({ type: VIEW_TYPE_SYMBOL_STATS, active: true });
        }
        await workspace.revealLeaf(leaf);
        workspace.setActiveLeaf(leaf, { focus: true });
    }

    // Opens the journal entry for a date, creating it if it doesn't exist.
    // With `confirm`, asks first (the calendar's "Confirm before creating").
    openJournal(date: string, options: { pane?: PaneType | false; confirm?: boolean } = {}) {
        return openEntry(this, date, {
            pane: options.pane,
            ask: options.confirm
                ? (path) =>
                      new Promise<boolean>((resolve) =>
                          new ConfirmModal(this.app, {
                              title: "New journal entry",
                              message: `There's no journal entry for this day yet. Create "${path}"?`,
                              confirmText: "Create",
                              onConfirm: () => resolve(true),
                              onCancel: () => resolve(false),
                          }).open()
                      )
                : undefined,
        });
    }

    // Previous/next journal entry from the one in the editor.
    private stepJournal(direction: -1 | 1, checking: boolean): boolean {
        const date = activeEntryDate(this);
        if (!date) return false;
        if (checking) return true;
        const target = adjacentEntry(this, date, direction);
        if (!target) {
            new Notice(direction < 0 ? "No earlier journal entry." : "No later journal entry.");
            return true;
        }
        this.openJournal(target);
        return true;
    }

    // Opens the symbol explorer as a tab in the main area, reusing an open
    // one. With a symbol key, shows that symbol's entries.
    async openExplorer(symbol?: string) {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_EXPLORER)[0];
        if (!leaf) {
            leaf = workspace.getLeaf("tab");
            await leaf.setViewState({
                type: VIEW_TYPE_SYMBOL_EXPLORER,
                active: true,
                state: symbol === undefined ? {} : { symbol },
            });
        } else if (symbol !== undefined && leaf.view instanceof SymbolExplorerView) {
            leaf.view.select(symbol, false);
        }
        await workspace.revealLeaf(leaf);
        workspace.setActiveLeaf(leaf, { focus: true });
    }

    // Opens the people page as a tab, reusing an open one; `person` selects
    // someone (a person key from getPeople()).
    async openPeople(person?: string) {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_PEOPLE)[0];
        if (!leaf) {
            leaf = workspace.getLeaf("tab");
            await leaf.setViewState({
                type: VIEW_TYPE_SYMBOL_PEOPLE,
                active: true,
                state: person === undefined ? {} : { person },
            });
        } else if (person !== undefined && leaf.view instanceof SymbolPeopleView) {
            leaf.view.select(person, false);
        }
        await workspace.revealLeaf(leaf);
        workspace.setActiveLeaf(leaf, { focus: true });
    }

    // Opens the Mental page as a tab, reusing an open one.
    async openMental() {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_MENTAL)[0];
        if (!leaf) {
            leaf = workspace.getLeaf("tab");
            await leaf.setViewState({ type: VIEW_TYPE_SYMBOL_MENTAL, active: true });
        }
        await workspace.revealLeaf(leaf);
        workspace.setActiveLeaf(leaf, { focus: true });
    }

    // `tab` picks the settings tab to show, e.g. "mental".
    openSettings(tab?: SettingsTabId) {
        if (tab && this.settingTab) this.settingTab.activeTab = tab;
        // Undocumented but long-standing API for opening a settings tab.
        const setting = (this.app as any).setting;
        setting?.open();
        setting?.openTabById(this.manifest.id);
    }

    async activateView() {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE_SYMBOL_ATLAS)[0];
        if (!leaf) {
            const right = workspace.getRightLeaf(false);
            if (!right) return;
            await right.setViewState({ type: VIEW_TYPE_SYMBOL_ATLAS, active: true });
            leaf = right;
        }
        await workspace.revealLeaf(leaf);
    }

    // Looks up the configured source note, tolerating paths that don't match
    // the vault byte-for-byte (see resolveNotePath). When a looser match is
    // found, the stored path is corrected so later lookups and the "changed"
    // listener hit it directly.
    resolveSourceFile(): TFile | null {
        const stored = this.settings.noteSourcePath;
        if (!stored) return null;
        const direct = this.app.vault.getFileByPath(normalizePath(stored));
        if (direct) return direct;

        const resolved = resolveNotePath(
            stored,
            this.app.vault.getMarkdownFiles().map((f) => f.path)
        );
        const file = resolved ? this.app.vault.getFileByPath(resolved) : null;
        if (file && file.path !== stored) {
            this.settings.noteSourcePath = file.path;
            this.saveSettings();
        }
        return file;
    }

    // Startup variant of syncFromNote(): if the note (or its metadata) isn't
    // indexed yet, waits for the vault to catch up instead of immediately
    // reporting it missing.
    private async startupSync() {
        const ready = () => {
            const file = this.resolveSourceFile();
            return !!file && !!this.app.metadataCache.getFileCache(file);
        };
        if (!ready()) {
            await this.waitFor(ready, STARTUP_SYNC_TIMEOUT_MS);
        }
        await this.syncFromNote({ silent: true });
    }

    // Resolves once check() passes (re-tested on every vault/metadata event)
    // or after timeoutMs, whichever comes first.
    private waitFor(check: () => boolean, timeoutMs: number): Promise<void> {
        return new Promise((resolve) => {
            const refs: EventRef[] = [];
            let timer = 0;
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                window.clearTimeout(timer);
                for (const ref of refs) this.app.metadataCache.offref(ref);
                resolve();
            };
            const test = () => {
                if (check()) finish();
            };
            refs.push(this.app.metadataCache.on("changed", test));
            refs.push(this.app.metadataCache.on("resolved", test));
            timer = window.setTimeout(finish, timeoutMs);
            // Also release the wait if the plugin is unloaded meanwhile.
            this.register(finish);
        });
    }

    // Re-parses the configured note+heading and merges the result into
    // settings.symbols. Every failure path Notices and returns WITHOUT
    // touching settings.symbols — a typo'd path/heading, or a heading that
    // temporarily has no matching list items, must never silently wipe the
    // user's list. Never calls the settings tab's render() itself: a
    // background sync firing mid-keystroke in its note-picker field would
    // otherwise blow away that input. A sync requested while one is already
    // running is queued and runs right after, so the last edit always wins.
    async syncFromNote(options?: { silent?: boolean }): Promise<void> {
        if (this.syncInFlight) {
            this.syncQueued = true;
            return;
        }
        this.syncInFlight = true;
        try {
            await this.doSyncFromNote(options?.silent ?? false);
        } finally {
            this.syncInFlight = false;
        }
        if (this.syncQueued) {
            this.syncQueued = false;
            await this.syncFromNote({ silent: true });
        }
    }

    private async doSyncFromNote(silent: boolean): Promise<void> {
        const { symbolSource, noteSourcePath, noteSourceHeading } = this.settings;
        if (symbolSource !== "note" || !noteSourcePath || !noteSourceHeading) {
            return;
        }

        const file = this.resolveSourceFile();
        if (!file) {
            new Notice(`Daily Journal Atlas: source note not found: "${noteSourcePath}"`);
            return;
        }

        const cache = this.app.metadataCache.getFileCache(file);
        if (!cache) {
            // Not indexed yet; the "changed" listener re-syncs once it is.
            if (!silent) {
                new Notice(`Daily Journal Atlas: "${file.path}" is still being indexed. Try again in a moment.`);
            }
            return;
        }

        const content = await this.app.vault.cachedRead(file);
        const lines = extractSection(content, cache.headings ?? [], noteSourceHeading);
        if (lines === null) {
            new Notice(
                `Daily Journal Atlas: heading "${noteSourceHeading}" not found in "${file.path}"`
            );
            return;
        }

        const parsed = parseSymbolsFromLines(lines);
        if (parsed.length === 0) {
            new Notice(
                `Daily Journal Atlas: no "emoji:: descriptor" list items found under "${noteSourceHeading}". Existing symbols were not changed.`
            );
            return;
        }

        this.settings.symbols = mergeParsedSymbols(parsed, this.settings.symbols);
        this.settings.noteSourceLastSynced = Date.now();
        await this.saveSettings();
        if (!silent) {
            new Notice(`Daily Journal Atlas: synced ${parsed.length} symbols from "${file.path}".`);
        }
    }

    getSortedSymbols(): SymbolEntry[] {
        const symbols = [...this.settings.symbols];
        if (this.settings.sortMode === "alpha") {
            symbols.sort((a, b) => a.name.localeCompare(b.name));
        } else {
            symbols.sort((a, b) => {
                const aTime = a.lastUsed ?? 0;
                const bTime = b.lastUsed ?? 0;
                if (aTime === bTime) return a.name.localeCompare(b.name);
                return bTime - aTime;
            });
        }
        return symbols;
    }

    async markUsed(entry: SymbolEntry) {
        const target = this.settings.symbols.find((s) => s.id === entry.id);
        if (target) {
            target.lastUsed = Date.now();
            target.useCount = (target.useCount ?? 0) + 1;
            await this.saveSettings();
        }
    }

    async insertSymbol(editor: Editor, entry: SymbolEntry) {
        editor.replaceSelection(entry.emoji + this.settings.symbolSuffix);
        await this.markUsed(entry);
    }

    // Inserts into the note the user was last editing — used from the
    // sidebar, where focus has moved off the editor. Falls back to the
    // clipboard when no note is open. Returns whether it inserted.
    async insertIntoLastEditor(entry: SymbolEntry): Promise<boolean> {
        const leaf = this.lastMarkdownLeaf();
        const view = leaf?.view;
        if (leaf && view instanceof MarkdownView && view.getMode() === "source") {
            this.app.workspace.setActiveLeaf(leaf, { focus: true });
            await this.insertSymbol(view.editor, entry);
            view.editor.focus();
            return true;
        }
        await this.copySymbol(entry, "No note in editing mode — copied");
        return false;
    }

    // The most recently active note: usually the most recent main-area tab,
    // but that can be the stats page, so fall back to the markdown tab that
    // was active last.
    private lastMarkdownLeaf(): WorkspaceLeaf | null {
        const recent = this.app.workspace.getMostRecentLeaf();
        if (recent?.view instanceof MarkdownView) return recent;
        const leaves = this.app.workspace.getLeavesOfType("markdown");
        // activeTime is undocumented; without it, any open note will do.
        const time = (l: WorkspaceLeaf) => (l as unknown as { activeTime?: number }).activeTime ?? 0;
        return leaves.sort((a, b) => time(b) - time(a))[0] ?? null;
    }

    async copySymbol(entry: SymbolEntry, prefix = "Copied") {
        try {
            await navigator.clipboard.writeText(entry.emoji + this.settings.symbolSuffix);
            new Notice(`${prefix} ${entry.emoji} to clipboard.`);
        } catch {
            new Notice("Daily Journal Atlas: couldn't access the clipboard.");
        }
    }
}

class SymbolPickerModal extends FuzzySuggestModal<SymbolEntry> {
    plugin: SymbolAtlasPlugin;
    editor: Editor;

    constructor(app: App, plugin: SymbolAtlasPlugin, editor: Editor) {
        super(app);
        this.plugin = plugin;
        this.editor = editor;
        this.setPlaceholder("Search by descriptor or emoji name...");
        this.setInstructions([
            { command: "↑↓", purpose: "navigate" },
            { command: "↵", purpose: "insert" },
            { command: "esc", purpose: "dismiss" },
        ]);
    }

    getItems(): SymbolEntry[] {
        return this.plugin.getSortedSymbols();
    }

    // This is what FuzzySuggestModal actually searches against. Combining
    // the descriptor with the subtitle and the emoji's real Unicode name
    // (e.g. "brain", "television") lets users find a symbol by any of them.
    getItemText(item: SymbolEntry): string {
        return [item.name, item.subtitle, getEmojiNames(item.emoji)]
            .filter((part) => !!part)
            .join(" ");
    }

    renderSuggestion(match: FuzzyMatch<SymbolEntry>, el: HTMLElement) {
        const item = match.item;
        el.addClass("symbol-atlas-suggestion-item");
        const emojiSpan = el.createSpan({ cls: "symbol-atlas-emoji" });
        emojiSpan.setText(item.emoji);
        const textEl = el.createDiv({ cls: "symbol-atlas-text" });
        textEl.createDiv({ cls: "symbol-atlas-name", text: item.name });
        if (item.subtitle) {
            textEl.createDiv({ cls: "symbol-atlas-subtitle", text: item.subtitle });
        }
    }

    async onChooseItem(item: SymbolEntry) {
        await this.plugin.insertSymbol(this.editor, item);
        new Notice(`Inserted ${item.emoji} (${item.name})`);
    }
}

interface ConfirmModalOptions {
    title?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    isDestructive?: boolean;
    onConfirm: () => void | Promise<void>;
    onCancel?: () => void; // closed without confirming
}

// Generic Cancel/Confirm modal used by every destructive action in this
// plugin (delete, import-replace). Native window.confirm() is avoided
// because it's unreliable in mobile WebViews, and this plugin isn't
// desktop-only.
class ConfirmModal extends Modal {
    options: ConfirmModalOptions;
    private confirmed = false;

    constructor(app: App, options: ConfirmModalOptions) {
        super(app);
        this.options = options;
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();

        if (this.options.title) {
            contentEl.createEl("h2", { text: this.options.title });
        }
        contentEl.createEl("p", { text: this.options.message });

        const buttonRow = new Setting(contentEl);
        buttonRow.addButton((button) =>
            button
                .setButtonText(this.options.cancelText ?? "Cancel")
                .onClick(() => this.close())
        );
        buttonRow.addButton((button) => {
            button
                .setButtonText(this.options.confirmText ?? "Confirm")
                .onClick(async () => {
                    this.confirmed = true;
                    this.close();
                    await this.options.onConfirm();
                });
            if (this.options.isDestructive) {
                button.setWarning();
            } else {
                button.setCta();
            }
        });
    }

    onClose() {
        this.contentEl.empty();
        if (!this.confirmed) this.options.onCancel?.();
    }
}

interface SymbolEditResult {
    emoji: string;
    name: string;
    subtitle: string;
}

// Replaces the old window.prompt()-based edit flow: a real Modal works
// reliably on mobile, and lets you fix a mistyped emoji, not just the
// descriptor.
class SymbolEditModal extends Modal {
    onSubmit: (result: SymbolEditResult) => void;
    value: SymbolEditResult;

    title: string;

    constructor(
        app: App,
        entry: SymbolEntry,
        onSubmit: (result: SymbolEditResult) => void,
        title = "Edit symbol"
    ) {
        super(app);
        this.title = title;
        this.onSubmit = onSubmit;
        this.value = { emoji: entry.emoji, name: entry.name, subtitle: entry.subtitle ?? "" };
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h2", { text: this.title });

        new Setting(contentEl).setName("Emoji").addText((text) =>
            text.setValue(this.value.emoji).onChange((value) => {
                this.value.emoji = value.trim();
            })
        );

        new Setting(contentEl).setName("Descriptor").addText((text) =>
            text.setValue(this.value.name).onChange((value) => {
                this.value.name = value.trim();
            })
        );

        new Setting(contentEl)
            .setName("Subtitle")
            .setDesc("Optional extra context shown under the descriptor.")
            .addText((text) =>
                text.setValue(this.value.subtitle).onChange((value) => {
                    this.value.subtitle = value.trim();
                })
            );

        const buttonRow = new Setting(contentEl);
        buttonRow.addButton((button) =>
            button.setButtonText("Cancel").onClick(() => this.close())
        );
        buttonRow.addButton((button) =>
            button
                .setButtonText("Save")
                .setCta()
                .onClick(() => {
                    if (!this.value.emoji || !this.value.name) {
                        new Notice(
                            "Please provide both an emoji and a descriptor."
                        );
                        return;
                    }
                    this.onSubmit({ ...this.value });
                    this.close();
                })
        );
    }

    onClose() {
        this.contentEl.empty();
    }
}

// Type-ahead note picker for the "Source note" settings field. Neither
// setValue() nor close() happen automatically on selection, so both are
// called explicitly here rather than relying on the base class's own
// selectSuggestion default (undocumented for a non-string generic type).
class NoteSuggest extends AbstractInputSuggest<TFile> {
    onPick: (file: TFile) => void;

    constructor(app: App, inputEl: HTMLInputElement, onPick: (file: TFile) => void) {
        super(app, inputEl);
        this.onPick = onPick;
        this.limit = 20;
    }

    protected getSuggestions(query: string): TFile[] {
        const q = query.toLowerCase();
        return this.app.vault
            .getMarkdownFiles()
            .filter((f) => f.path.toLowerCase().includes(q))
            .sort((a, b) => a.path.localeCompare(b.path));
    }

    renderSuggestion(file: TFile, el: HTMLElement): void {
        el.setText(file.path);
    }

    selectSuggestion(file: TFile, evt: MouseEvent | KeyboardEvent): void {
        this.setValue(file.path);
        this.close();
        this.onPick(file);
    }
}

class FolderSuggest extends AbstractInputSuggest<TFolder> {
    onPick: (folder: TFolder) => void;

    constructor(app: App, inputEl: HTMLInputElement, onPick: (folder: TFolder) => void) {
        super(app, inputEl);
        this.onPick = onPick;
        this.limit = 20;
    }

    protected getSuggestions(query: string): TFolder[] {
        const q = query.toLowerCase();
        return this.app.vault
            .getAllLoadedFiles()
            .filter((f): f is TFolder => f instanceof TFolder && !f.isRoot() && f.path.toLowerCase().includes(q))
            .sort((a, b) => a.path.localeCompare(b.path));
    }

    renderSuggestion(folder: TFolder, el: HTMLElement): void {
        el.setText(folder.path);
    }

    selectSuggestion(folder: TFolder): void {
        this.setValue(folder.path);
        this.close();
        this.onPick(folder);
    }
}

class SymbolAtlasSettingTab extends PluginSettingTab {
    plugin: SymbolAtlasPlugin;
    private updateNewEntryPreview: (() => void) | null = null;
    activeTab: SettingsTabId = "symbols";

    constructor(app: App, plugin: SymbolAtlasPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display(): void {
        this.render();
    }

    hide(): void {}

    render(): void {
        const root = this.containerEl;
        root.empty();
        root.addClass("symbol-atlas-settings");
        this.updateNewEntryPreview = null;

        const tabs = root.createDiv({ cls: "symbol-atlas-settings-tabs", attr: { role: "tablist" } });
        for (const [id, label] of SETTINGS_TABS) {
            const tab = tabs.createEl("button", {
                cls: "symbol-atlas-settings-tab",
                text: label,
                attr: { role: "tab", "aria-selected": String(id === this.activeTab) },
            });
            if (id === this.activeTab) tab.addClass("is-active");
            tab.addEventListener("click", () => {
                if (this.activeTab === id) return;
                this.activeTab = id;
                this.render();
            });
        }

        const containerEl = root.createDiv({ cls: "symbol-atlas-settings-panel", attr: { role: "tabpanel" } });
        switch (this.activeTab) {
            case "symbols":
                this.renderSymbolSettings(containerEl);
                break;
            case "sidebar":
                this.renderSidebarSettings(containerEl);
                break;
            case "journal":
                this.renderJournalSettings(containerEl);
                break;
            case "people":
                this.renderPeopleSettings(containerEl);
                break;
            case "mental":
                this.renderMentalSettings(containerEl);
                break;
            case "stats":
                this.renderStatToggles(containerEl);
                break;
        }
    }

    // Marks a text field that holds a path or format, so it's wide enough to read.
    private wide(text: TextComponent) {
        text.inputEl.addClass("symbol-atlas-wide-input");
        return text;
    }

    private renderSymbolSettings(containerEl: HTMLElement) {
        new Setting(containerEl)
            .setName("Default sort mode")
            .setDesc("How the picker orders symbols when it opens.")
            .addDropdown((dropdown) =>
                dropdown
                    .addOption("recent", "Recently used")
                    .addOption("alpha", "Alphabetical (by name)")
                    .setValue(this.plugin.settings.sortMode)
                    .onChange(async (value) => {
                        this.plugin.settings.sortMode = value as SortMode;
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("Text to insert after each symbol")
            .setDesc(
                'Automatically added right after the emoji when you pick it, e.g. "::". Leave blank to insert just the symbol.'
            )
            .addText((text) =>
                text
                    .setPlaceholder("::")
                    .setValue(this.plugin.settings.symbolSuffix)
                    .onChange(async (value) => {
                        this.plugin.settings.symbolSuffix = value;
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("Symbol source")
            .setDesc("Manage symbols directly, or mirror them from a list in a note.")
            .addDropdown((dropdown) =>
                dropdown
                    .addOption("manual", "Manual list")
                    .addOption("note", "Vault note")
                    .setValue(this.plugin.settings.symbolSource)
                    .onChange(async (value) => {
                        const next = value as SymbolSource;
                        const switchingToNote =
                            next === "note" && this.plugin.settings.symbolSource !== "note";
                        const readyToSync =
                            !!this.plugin.settings.noteSourcePath &&
                            !!this.plugin.settings.noteSourceHeading;
                        const wouldReplace = this.plugin.settings.symbols.length > 0;

                        const applyModeChange = async () => {
                            this.plugin.settings.symbolSource = next;
                            await this.plugin.saveSettings();
                            if (switchingToNote && readyToSync) {
                                await this.plugin.syncFromNote();
                            }
                            this.render();
                        };

                        if (switchingToNote && readyToSync && wouldReplace) {
                            new ConfirmModal(this.app, {
                                title: "Switch to note source",
                                message: `This will replace your existing ${this.plugin.settings.symbols.length} symbol(s) with symbols parsed from the configured note. This cannot be undone.`,
                                confirmText: "Switch",
                                isDestructive: true,
                                onConfirm: applyModeChange,
                            }).open();
                        } else {
                            await applyModeChange();
                        }
                    })
            );

        if (this.plugin.settings.symbolSource === "manual") {
            new Setting(containerEl).setName("Add a new symbol").setHeading();

            let newEmoji = "";
            let newName = "";
            let newSubtitle = "";

            const addSetting = new Setting(containerEl)
                .setClass("symbol-atlas-add-symbol")
                .setName("New symbol")
                .setDesc(
                    "Enter an emoji and a descriptive name (plus an optional subtitle), then click Add."
                );

            addSetting.addText((text) =>
                text
                    .setPlaceholder("Emoji (e.g. 🎯)")
                    .onChange((value) => {
                        newEmoji = value.trim();
                    })
            );

            addSetting.addText((text) =>
                text
                    .setPlaceholder("Descriptor (e.g. goal / target)")
                    .onChange((value) => {
                        newName = value.trim();
                    })
            );

            addSetting.addText((text) =>
                text.setPlaceholder("Subtitle (optional)").onChange((value) => {
                    newSubtitle = value.trim();
                })
            );

            addSetting.addButton((button) =>
                button
                    .setButtonText("Add")
                    .setCta()
                    .onClick(async () => {
                        if (!newEmoji || !newName) {
                            new Notice("Please provide both an emoji and a descriptor.");
                            return;
                        }
                        const entry: SymbolEntry = {
                            id: generateId(),
                            emoji: newEmoji,
                            name: newName,
                        };
                        if (newSubtitle) entry.subtitle = newSubtitle;
                        this.plugin.settings.symbols.push(entry);
                        await this.plugin.saveSettings();
                        new Notice(`Added ${newEmoji} (${newName})`);
                        this.render();
                    })
            );
        } else {
            new Setting(containerEl).setName("Note source").setHeading();

            new Setting(containerEl)
                .setName("Source note")
                .setDesc("Start typing to search your vault for a note.")
                .addText((text) => {
                    this.wide(text).setPlaceholder("e.g. 05 - Journal/Symbol Atlas.md");
                    text.setValue(this.plugin.settings.noteSourcePath);
                    new NoteSuggest(this.app, text.inputEl, async (file) => {
                        text.setValue(file.path);
                        this.plugin.settings.noteSourcePath = file.path;
                        this.plugin.settings.noteSourceHeading = "";
                        await this.plugin.saveSettings();
                        this.render();
                    });
                });

            const currentFile = this.plugin.resolveSourceFile();
            const headings = currentFile
                ? (this.app.metadataCache.getFileCache(currentFile)?.headings ?? []).filter(
                      (h) => h.level === 2
                  )
                : [];
            const configuredHeading = this.plugin.settings.noteSourceHeading;
            const matchedHeading = headings.find((h) =>
                headingMatches(h.heading, configuredHeading)
            );
            const headingMissing = !!configuredHeading && !matchedHeading;

            new Setting(containerEl)
                .setName("Heading")
                .setDesc(
                    !this.plugin.settings.noteSourcePath
                        ? "Choose a source note first."
                        : !currentFile
                        ? `Note not found: "${this.plugin.settings.noteSourcePath}". Re-select it above.`
                        : headingMissing
                        ? `Heading "${configuredHeading}" not found in this note (renamed?). Pick a heading below.`
                        : headings.length === 0
                        ? "This note has no level-2 (##) headings."
                        : "Symbols are parsed from the list items under this heading."
                )
                .addDropdown((dropdown) => {
                    dropdown.addOption("", "— Select a heading —");
                    if (headingMissing) {
                        dropdown.addOption(configuredHeading, `${configuredHeading} (not found)`);
                    }
                    for (const h of headings) {
                        dropdown.addOption(h.heading, h.heading);
                    }
                    dropdown.setValue(matchedHeading?.heading ?? configuredHeading);
                    dropdown.setDisabled(!currentFile || headings.length === 0);
                    dropdown.onChange(async (value) => {
                        const wouldReplace = this.plugin.settings.symbols.length > 0;
                        const applyHeadingChange = async () => {
                            this.plugin.settings.noteSourceHeading = value;
                            await this.plugin.saveSettings();
                            if (value) await this.plugin.syncFromNote();
                            this.render();
                        };
                        if (value && wouldReplace) {
                            new ConfirmModal(this.app, {
                                title: "Change source heading",
                                message: `This will replace your existing ${this.plugin.settings.symbols.length} symbol(s) with symbols parsed from "${value}". This cannot be undone.`,
                                confirmText: "Switch",
                                isDestructive: true,
                                onConfirm: applyHeadingChange,
                            }).open();
                        } else {
                            await applyHeadingChange();
                        }
                    });
                });

            new Setting(containerEl)
                .setName("Sync now")
                .setDesc(
                    this.plugin.settings.noteSourceLastSynced
                        ? `${this.plugin.settings.symbols.length} symbols · last synced ${new Date(
                              this.plugin.settings.noteSourceLastSynced
                          ).toLocaleString()}`
                        : "Not yet synced."
                )
                .addButton((button) =>
                    button
                        .setButtonText("Sync now")
                        .setCta()
                        .onClick(async () => {
                            await this.plugin.syncFromNote();
                            this.render();
                        })
                );
        }

        new Setting(containerEl).setName("Existing symbols").setHeading();

        const sorted = this.plugin.getSortedSymbols();

        sorted.forEach((entry) => {
            const lastUsed = entry.lastUsed
                ? `Last used: ${new Date(entry.lastUsed).toLocaleString()}`
                : "Never used";
            const usage = entry.useCount ? `Used ${entry.useCount}× · ${lastUsed}` : lastUsed;
            const row = new Setting(containerEl)
                .setName(`${entry.emoji}  ${entry.name}`)
                .setDesc(entry.subtitle ? `${entry.subtitle} — ${usage}` : usage);

            if (this.plugin.settings.symbolSource === "manual") {
                row.addButton((button) =>
                    button
                        .setIcon("pencil")
                        .setTooltip("Edit")
                        .onClick(() => {
                            new SymbolEditModal(this.app, entry, async (result) => {
                                const target = this.plugin.settings.symbols.find(
                                    (s) => s.id === entry.id
                                );
                                if (target) {
                                    target.emoji = result.emoji;
                                    target.name = result.name;
                                    if (result.subtitle) target.subtitle = result.subtitle;
                                    else delete target.subtitle;
                                    await this.plugin.saveSettings();
                                    this.render();
                                }
                            }).open();
                        })
                );

                row.addButton((button) =>
                    button
                        .setIcon("trash")
                        .setTooltip("Delete")
                        .onClick(() => {
                            new ConfirmModal(this.app, {
                                title: "Delete symbol",
                                message: `Delete ${entry.emoji} "${entry.name}"? This cannot be undone.`,
                                confirmText: "Delete",
                                isDestructive: true,
                                onConfirm: async () => {
                                    this.plugin.settings.symbols =
                                        this.plugin.settings.symbols.filter(
                                            (s) => s.id !== entry.id
                                        );
                                    await this.plugin.saveSettings();
                                    this.render();
                                },
                            }).open();
                        })
                );
            }
        });

        new Setting(containerEl).setName("Import / export").setHeading();

        new Setting(containerEl)
            .setName("Export Symbol Atlas as JSON")
            .setDesc("Copies your full symbol list to the clipboard.")
            .addButton((button) =>
                button.setButtonText("Copy JSON").onClick(async () => {
                    try {
                        await navigator.clipboard.writeText(
                            JSON.stringify(this.plugin.settings.symbols, null, 2)
                        );
                        new Notice("Symbol Atlas copied to clipboard.");
                    } catch {
                        new Notice("Daily Journal Atlas: couldn't access the clipboard.");
                    }
                })
            );

        if (this.plugin.settings.symbolSource === "manual") {
            let importText = "";
            new Setting(containerEl)
                .setName("Import Symbol Atlas JSON")
                .setDesc(
                    "Paste a JSON array of {emoji, name} objects, then click Import. " +
                        "You'll be asked to confirm before it replaces your current list."
                )
                .addTextArea((text) => {
                    text.setPlaceholder('[{"emoji":"🎯","name":"goal"}]');
                    text.onChange((value) => {
                        importText = value;
                    });
                })
                .addButton((button) =>
                    button
                        .setButtonText("Import")
                        .setWarning()
                        .onClick(() => {
                            let imported: SymbolEntry[];
                            try {
                                imported = parseImportedSymbols(importText);
                            } catch (e) {
                                new Notice(
                                    e instanceof Error
                                        ? e.message
                                        : "Invalid JSON. Import failed."
                                );
                                return;
                            }

                            const currentCount = this.plugin.settings.symbols.length;
                            const importedCount = imported.length;
                            new ConfirmModal(this.app, {
                                title: "Import Symbol Atlas",
                                message:
                                    `This will replace your existing ${currentCount} symbol${currentCount === 1 ? "" : "s"} ` +
                                    `with ${importedCount} imported symbol${importedCount === 1 ? "" : "s"}. This cannot be undone.`,
                                confirmText: "Import",
                                isDestructive: true,
                                onConfirm: async () => {
                                    this.plugin.settings.symbols = imported;
                                    await this.plugin.saveSettings();
                                    new Notice("Symbol Atlas imported successfully.");
                                    this.render();
                                },
                            }).open();
                        })
                );
        } else {
            new Setting(containerEl).setDesc(
                'Symbols are managed from the configured note above. Switch to "Manual list" to add, edit, delete, or import symbols directly.'
            );
        }
    }

    private renderSidebarSettings(containerEl: HTMLElement) {
        const { settings } = this.plugin;
        new Setting(containerEl)
            .setName("Layout")
            .setDesc("How symbols are shown in the sidebar when it opens. The grid/list button there switches it for the moment.")
            .addDropdown((d) =>
                d
                    .addOption("list", "List (emoji and name)")
                    .addOption("grid", "Grid (emoji buttons)")
                    .setValue(settings.sidebarLayout)
                    .onChange(async (value) => {
                        settings.sidebarLayout = value as SidebarLayout;
                        await this.plugin.saveSettings();
                    })
            );
        new Setting(containerEl)
            .setName("Show descriptions by default")
            .setDesc("Show each symbol's subtitle under its name in the list. The eye button there hides or shows them for the moment.")
            .addToggle((t) =>
                t.setValue(settings.sidebarShowSubtitles).onChange(async (value) => {
                    settings.sidebarShowSubtitles = value;
                    await this.plugin.saveSettings();
                })
            );
        new Setting(containerEl)
            .setName("Show calendar")
            .setDesc("A month calendar at the top. Click a day to open its journal entry (or create it).")
            .addToggle((t) =>
                t.setValue(settings.sidebarCalendar).onChange(async (value) => {
                    settings.sidebarCalendar = value;
                    await this.plugin.saveSettings();
                })
            );
        new Setting(containerEl)
            .setName("Week starts on")
            .setDesc("The first column of the calendar.")
            .addDropdown((d) =>
                d
                    .addOption("monday", "Monday")
                    .addOption("sunday", "Sunday")
                    .setValue(settings.calendarWeekStart)
                    .onChange(async (value) => {
                        settings.calendarWeekStart = value as "monday" | "sunday";
                        await this.plugin.saveSettings();
                    })
            );
        new Setting(containerEl)
            .setName("Calendar dots show")
            .setDesc("Up to five dots under each day. With symbols, a hollow dot means the entry has none.")
            .addDropdown((d) =>
                d
                    .addOption("symbols", "Different symbols logged")
                    .addOption("words", "Words written")
                    .setValue(settings.calendarDots)
                    .onChange(async (value) => {
                        settings.calendarDots = value as "symbols" | "words";
                        await this.plugin.saveSettings();
                        this.render();
                    })
            );
        if (settings.calendarDots === "words") {
            new Setting(containerEl)
                .setName("Words per dot")
                .setDesc(
                    `One dot for every full ${settings.calendarWordsPerDot} words, like the Calendar plugin: any entry gets at least one, and five dots means ${5 * settings.calendarWordsPerDot} words or more. Frontmatter, code blocks, comments and the symbols themselves aren't counted.`
                )
                .addText((text) => {
                    text.inputEl.type = "number";
                    text.inputEl.min = "1";
                    text.setValue(String(settings.calendarWordsPerDot)).onChange(async (value) => {
                        const n = Math.round(Number(value));
                        if (!Number.isFinite(n) || n < 1) return;
                        settings.calendarWordsPerDot = n;
                        await this.plugin.saveSettings();
                    });
                    text.inputEl.addEventListener("blur", () => this.render());
                });
        }
        new Setting(containerEl)
            .setName("Show overview")
            .setDesc("A few totals at the top, plus what you've logged in today's daily note.")
            .addToggle((t) =>
                t.setValue(settings.sidebarOverview).onChange(async (value) => {
                    settings.sidebarOverview = value;
                    await this.plugin.saveSettings();
                })
            );
        new Setting(containerEl)
            .setName("Show a summary under each symbol")
            .setDesc('One short line in the list, e.g. "34× · last 3d ago". Everything else is on the stats page.')
            .addToggle((t) =>
                t.setValue(settings.sidebarSummary).onChange(async (value) => {
                    settings.sidebarSummary = value;
                    await this.plugin.saveSettings();
                })
            );
    }

    private renderJournalSettings(containerEl: HTMLElement) {
        const { settings } = this.plugin;
        containerEl.createEl("p", {
            cls: "setting-item-description",
            text:
                "Date-based stats (last logged, streaks, heatmap, …) come from your daily notes. Tell the plugin where they live and how they're named, so each note's date can be read from its file name.",
        });

        let preview: HTMLElement;
        const updatePreview = () => {
            const dateOf = journalDater(settings.journalFolder, settings.journalDateFormat);
            const matched = this.app.vault
                .getMarkdownFiles()
                .map((f) => ({ f, date: dateOf(f.path) }))
                .filter((x): x is { f: TFile; date: string } => x.date !== null)
                .sort((a, b) => b.date.localeCompare(a.date));
            preview.empty();
            if (!compileDateFormat(settings.journalDateFormat)) {
                preview.setText("The format needs a year (YYYY), month (MM, MMM…) and day (DD, D, Do).");
                preview.addClass("mod-warning");
                return;
            }
            preview.removeClass("mod-warning");
            if (matched.length === 0) {
                preview.setText("No notes match yet. Check the folder and format.");
                preview.addClass("mod-warning");
                return;
            }
            this.updateNewEntryPreview?.();
            const newest = matched[0];
            preview.setText(
                `Matches ${matched.length} note${matched.length === 1 ? "" : "s"}. Newest: "${newest.f.basename}" → ${newest.date}`
            );
        };

        new Setting(containerEl)
            .setName("Daily notes folder")
            .setDesc("Where your daily notes are (subfolders included). Leave blank to look through the whole vault.")
            .addText((text) => {
                this.wide(text).setPlaceholder("e.g. 05 - Journal").setValue(settings.journalFolder);
                const save = async (value: string) => {
                    settings.journalFolder = value.trim().replace(/^\/+|\/+$/g, "");
                    await this.plugin.saveSettings();
                    updatePreview();
                };
                text.onChange(save);
                new FolderSuggest(this.app, text.inputEl, (folder) => {
                    text.setValue(folder.path);
                    save(folder.path);
                });
            });

        const formatSetting = new Setting(containerEl)
            .setName("Daily note filename format")
            .addText((text) =>
                this.wide(text)
                    .setPlaceholder("YYYY-MM-DD")
                    .setValue(settings.journalDateFormat)
                    .onChange(async (value) => {
                        settings.journalDateFormat = value.trim();
                        await this.plugin.saveSettings();
                        updatePreview();
                    })
            );
        const desc = formatSetting.descEl;
        desc.appendText("Same syntax as the Daily Notes plugin: YYYY year, MM / M / MMM / MMMM month, DD / D / Do day, ddd / dddd weekday; put other words in [brackets]. For example, ");
        desc.createEl("code", { text: "[Journal] YYYY-MM-DD ddd" });
        desc.appendText(" matches “Journal 2026-10-05 Mon”.");
        preview = desc.createDiv({ cls: "symbol-atlas-format-preview" });

        // Offer the core Daily Notes plugin's own folder/format when it's on.
        const dailyNotes = (this.app as any).internalPlugins?.getPluginById?.("daily-notes");
        const dn = dailyNotes?.enabled ? dailyNotes.instance?.options : null;
        if (dn) {
            new Setting(containerEl)
                .setName("Use Daily Notes settings")
                .setDesc(`Copy the folder ("${dn.folder || "/"}") and format ("${dn.format || "YYYY-MM-DD"}") from the Daily Notes core plugin.`)
                .addButton((button) =>
                    button.setButtonText("Copy").onClick(async () => {
                        settings.journalFolder = (dn.folder ?? "").replace(/^\/+|\/+$/g, "");
                        settings.journalDateFormat = dn.format || "YYYY-MM-DD";
                        if (!settings.journalTemplate && dn.template) settings.journalTemplate = dn.template;
                        await this.plugin.saveSettings();
                        this.render();
                    })
                );
        }
        updatePreview();
        this.renderJournalCreation(containerEl);
    }

    // New entries: where they go, their template, and the calendar.
    private renderJournalCreation(containerEl: HTMLElement) {
        const { settings } = this.plugin;
        new Setting(containerEl).setName("New entries").setHeading();
        containerEl.createEl("p", {
            cls: "setting-item-description",
            text:
                "Daily Journal Atlas creates and opens journal entries itself (\"Open today's journal entry\", the sidebar calendar), using the settings above and below. It doesn't use or change the Daily notes core plugin, so that's free for other notes.",
        });

        let where: HTMLElement;
        const updateWhere = () => {
            where.empty();
            const path = newEntryPath(this.plugin, localToday());
            where.setText(`Today's entry: ${path}`);
            const ok = newEntriesAreRecognized(this.plugin);
            where.toggleClass("mod-warning", !ok);
            if (!ok) {
                where.appendText(
                    " — this wouldn't count as a journal entry. Keep the folder inside the daily notes folder, and check the format."
                );
            }
        };
        const folderSetting = new Setting(containerEl)
            .setName("New entry folder")
            .setDesc("Where new entries are created. Leave blank to use the daily notes folder.")
            .addText((text) => {
                this.wide(text).setPlaceholder(settings.journalFolder || "Vault root").setValue(settings.journalNewFolder);
                const save = async (value: string) => {
                    settings.journalNewFolder = value.trim().replace(/^\/+|\/+$/g, "");
                    await this.plugin.saveSettings();
                    updateWhere();
                };
                text.onChange(save);
                new FolderSuggest(this.app, text.inputEl, (folder) => {
                    text.setValue(folder.path);
                    save(folder.path);
                });
            });
        where = folderSetting.descEl.createDiv({ cls: "symbol-atlas-format-preview" });
        this.updateNewEntryPreview = updateWhere;
        updateWhere();

        const templateSetting = new Setting(containerEl)
            .setName("Template")
            .addText((text) => {
                this.wide(text).setPlaceholder("e.g. Templates/Journal.md").setValue(settings.journalTemplate);
                const save = async (value: string) => {
                    settings.journalTemplate = value.trim();
                    await this.plugin.saveSettings();
                };
                text.onChange(save);
                new NoteSuggest(this.app, text.inputEl, (file) => {
                    text.setValue(file.path);
                    save(file.path);
                });
            });
        const tdesc = templateSetting.descEl;
        tdesc.appendText("A note to copy into each new entry. Like Daily notes, it can use ");
        tdesc.createEl("code", { text: "{{date}}" });
        tdesc.appendText(", ");
        tdesc.createEl("code", { text: "{{title}}" });
        tdesc.appendText(", ");
        tdesc.createEl("code", { text: "{{time}}" });
        tdesc.appendText(" and ");
        tdesc.createEl("code", { text: "{{date:dddd, MMMM D}}" });
        tdesc.appendText(
            ". Leave blank to start empty, which lets other plugins fill it (e.g. a Templater folder template). Templater commands in the template are left for Templater."
        );

        new Setting(containerEl)
            .setName("Confirm before creating")
            .setDesc("Ask before creating an entry when you click a day without one in the calendar.")
            .addToggle((t) =>
                t.setValue(settings.journalConfirmCreate).onChange(async (value) => {
                    settings.journalConfirmCreate = value;
                    await this.plugin.saveSettings();
                })
            );

    }

    // People page: the master switch, and where people come from.
    private renderPeopleSettings(containerEl: HTMLElement) {
        const { settings } = this.plugin;
        containerEl.createEl("p", {
            cls: "setting-item-description",
            text:
                "A page for the people in your journal, like the symbol explorer: who you connected with, when, and what you wrote about them. Opens from the sidebar's \"People\" button or the \"Open people\" command.",
        });
        new Setting(containerEl)
            .setName("Enable people")
            .setDesc("Turning this off hides the page, its button and command, and keeps the settings below for later.")
            .addToggle((t) =>
                t.setValue(settings.peopleEnabled).onChange(async (value) => {
                    settings.peopleEnabled = value;
                    await this.plugin.saveSettings();
                    this.render();
                })
            );
        if (!settings.peopleEnabled) return;

        let summary: HTMLElement;
        let timer: number | null = null;
        const updateSummary = () => {
            if (timer !== null) window.clearTimeout(timer);
            timer = window.setTimeout(() => {
                timer = null;
                this.renderPeopleSummary(summary);
            }, 300);
        };
        const text = (
            name: string,
            desc: string | DocumentFragment,
            key: "peopleProperty" | "peopleMarker" | "peopleIconProperty" | "peopleTypePrefix" | "peopleIconPath",
            placeholder: string,
            wide = false
        ) =>
            new Setting(containerEl)
                .setName(name)
                .setDesc(desc)
                .addText((t) => {
                    if (wide) this.wide(t);
                    t.setPlaceholder(placeholder)
                        .setValue(settings[key])
                        .onChange(async (value) => {
                            settings[key] = key === "peopleIconPath" ? value.trim().replace(/^\/+/, "") : value.trim();
                            await this.plugin.saveSettings();
                            updateSummary();
                        });
                });

        text(
            "People property",
            "The frontmatter list of who you connected with that day. Items can be plain names or links to people notes.",
            "peopleProperty",
            "PersonalConnections"
        );

        new Setting(containerEl)
            .setName("People folder")
            .setDesc(
                "Where your people notes are. Plain names in the property match notes here (or their aliases), and links to these notes in people paragraphs count too. Notes linked from the property always count as people."
            )
            .addText((t) => {
                this.wide(t).setPlaceholder("e.g. People").setValue(settings.peopleFolder);
                const save = async (value: string) => {
                    settings.peopleFolder = value.trim().replace(/^\/+|\/+$/g, "");
                    await this.plugin.saveSettings();
                    updateSummary();
                };
                t.onChange(save);
                new FolderSuggest(this.app, t.inputEl, (folder) => {
                    t.setValue(folder.path);
                    save(folder.path);
                });
            });

        text(
            "People paragraph symbols",
            "Entries logged with these symbols (or a symbol starting with one, like 🌐🆙) are where you write about people. Separate several with spaces, e.g. 🌐 🍻. People linked in them count as connected that day. Entries from any symbol after the first only show when they mention someone.",
            "peopleMarker",
            "🌐"
        );
        text("Icon property", "The frontmatter property on a people note that names their icon.", "peopleIconProperty", "pmd_Icon");
        const iconDesc = createFragment((f) => {
            f.appendText("Where the icon image is, with ");
            f.createEl("code", { text: "{icon}" });
            f.appendText(" standing for the icon property's value, e.g. ");
            f.createEl("code", { text: "Icons/{icon}_normal.png" });
            f.appendText(". Leave blank if the property holds the image's own name or a link to it.");
        });
        text("Icon image", iconDesc, "peopleIconPath", "Icons/{icon}_normal.png", true);
        text(
            "Type tag prefix",
            "Tags on people notes under this prefix become types to filter by, e.g. person/family is \"family\". Leave blank to turn types off.",
            "peopleTypePrefix",
            "person/"
        );

        summary = containerEl.createDiv({ cls: "setting-item-description symbol-atlas-format-preview" });
        this.renderPeopleSummary(summary);
    }

    // A quick check of the people settings: how many people were found, and
    // whether their icons resolve.
    private renderPeopleSummary(el: HTMLElement) {
        el.empty();
        el.removeClass("mod-warning");
        if (!this.plugin.index.ready) {
            el.setText("Indexing notes…");
            return;
        }
        const { people, dayPeople } = this.plugin.getPeople();
        if (people.size === 0) {
            el.addClass("mod-warning");
            el.setText("No people found yet. Check the property name and your journal settings.");
            return;
        }
        let withNote = 0;
        let withIcon = 0;
        const missing: string[] = [];
        for (const p of people.values()) {
            if (!p.path) continue;
            withNote++;
            const icon = iconOf(this.plugin, p.path);
            if (icon?.file) withIcon++;
            else if (icon) missing.push(`${p.name} ("${icon.value}")`);
        }
        const folderNotes = this.app.vault.getMarkdownFiles().filter((f) => inPeopleFolder(this.plugin, f.path)).length;
        const parts = [
            `Found ${people.size} ${people.size === 1 ? "person" : "people"} on ${dayPeople.size} journal ${dayPeople.size === 1 ? "day" : "days"}`,
            `${withNote} with a note`,
            `${withIcon} with an icon`,
        ];
        if (this.plugin.settings.peopleFolder) parts.push(`${folderNotes} notes in the people folder`);
        el.setText(parts.join(" · ") + ".");
        if (missing.length > 0) {
            const warn = el.createDiv({ cls: "mod-warning" });
            warn.setText(
                `Icon image not found for ${missing.length}: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", …" : ""}.`
            );
        }
    }

    // Mental page: the master switch, where moods come from, and their points.
    private renderMentalSettings(containerEl: HTMLElement) {
        const { settings } = this.plugin;
        containerEl.createEl("p", {
            cls: "setting-item-description",
            text:
                "A page for your state of mind: each journal entry lists a few moods in a property, every mood is worth some points, and the day's score is the baseline plus those points. Opens from the sidebar's \"Mental\" button or the \"Open mental\" command.",
        });
        new Setting(containerEl)
            .setName("Enable mental")
            .setDesc("Turning this off hides the page, its button and command, and keeps the settings below for later.")
            .addToggle((t) =>
                t.setValue(settings.mentalEnabled).onChange(async (value) => {
                    settings.mentalEnabled = value;
                    await this.plugin.saveSettings();
                    this.render();
                })
            );
        if (!settings.mentalEnabled) return;

        let summary: HTMLElement;
        let timer: number | null = null;
        const updateSummary = () => {
            if (timer !== null) window.clearTimeout(timer);
            timer = window.setTimeout(() => {
                timer = null;
                this.renderMentalSummary(summary);
            }, 300);
        };

        new Setting(containerEl)
            .setName("Mood property")
            .setDesc("The frontmatter list of the day's moods.")
            .addText((t) =>
                t
                    .setPlaceholder("stateOfMind")
                    .setValue(settings.moodProperty)
                    .onChange(async (value) => {
                        settings.moodProperty = value.trim();
                        await this.plugin.saveSettings();
                        updateSummary();
                    })
            );
        new Setting(containerEl)
            .setName("Baseline")
            .setDesc("A day's score before its moods' points. Days with no moods score this.")
            .addText((t) => {
                t.inputEl.type = "number";
                t.setValue(String(settings.moodBaseline)).onChange(async (value) => {
                    const n = Number(value);
                    if (value.trim() === "" || !Number.isFinite(n)) return;
                    settings.moodBaseline = n;
                    await this.plugin.saveSettings();
                });
            });
        const iconDesc = createFragment((f) => {
            f.appendText("Where each mood's image is, with ");
            f.createEl("code", { text: "{mood}" });
            f.appendText(" standing for the mood's name, e.g. ");
            f.createEl("code", { text: "Icons/{mood}.png" });
            f.appendText(". Leave blank to show each mood's first letter.");
        });
        new Setting(containerEl)
            .setName("Mood image")
            .setDesc(iconDesc)
            .addText((t) =>
                this.wide(t)
                    .setPlaceholder("Icons/{mood}.png")
                    .setValue(settings.moodIconPath)
                    .onChange(async (value) => {
                        settings.moodIconPath = value.trim().replace(/^\/+/, "");
                        await this.plugin.saveSettings();
                        updateSummary();
                    })
            );

        new Setting(containerEl)
            .setName("Moods")
            .setDesc("Each mood's points. Moods in your notes that aren't listed here count as 0. Names ignore case.")
            .setHeading();
        const list = containerEl.createDiv({ cls: "symbol-atlas-mood-settings" });
        const renderList = () => {
            list.empty();
            settings.moodValues.forEach((mood, i) => {
                const row = new Setting(list).setClass("symbol-atlas-mood-setting");
                row.addText((t) =>
                    t
                        .setPlaceholder("Mood")
                        .setValue(mood.name)
                        .onChange(async (value) => {
                            mood.name = value.trim();
                            await this.plugin.saveSettings();
                            updateSummary();
                        })
                );
                row.addText((t) => {
                    t.inputEl.type = "number";
                    t.inputEl.addClass("symbol-atlas-mood-setting-points");
                    t.setValue(String(mood.value)).onChange(async (value) => {
                        const n = Number(value);
                        if (value.trim() === "" || !Number.isFinite(n)) return;
                        mood.value = n;
                        await this.plugin.saveSettings();
                    });
                });
                row.addExtraButton((b) =>
                    b
                        .setIcon("trash-2")
                        .setTooltip("Remove")
                        .onClick(async () => {
                            settings.moodValues.splice(i, 1);
                            await this.plugin.saveSettings();
                            renderList();
                            updateSummary();
                        })
                );
            });
        };
        renderList();
        new Setting(containerEl)
            .addButton((b) =>
                b.setButtonText("Add mood").onClick(async () => {
                    settings.moodValues.push({ name: "", value: 0 });
                    await this.plugin.saveSettings();
                    renderList();
                    const inputs = list.querySelectorAll<HTMLInputElement>(".symbol-atlas-mood-setting input[type=text]");
                    inputs[inputs.length - 1]?.focus();
                })
            )
            .addButton((b) =>
                b.setButtonText("Sort by points").onClick(async () => {
                    settings.moodValues.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
                    await this.plugin.saveSettings();
                    renderList();
                })
            );

        summary = containerEl.createDiv({ cls: "setting-item-description symbol-atlas-format-preview" });
        this.renderMentalSummary(summary, () => {
            renderList();
        });
    }

    // A quick check of the mental settings: how many days list a mood, moods
    // in notes that aren't listed (one tap to add them), and missing images.
    private renderMentalSummary(el: HTMLElement, onAdd?: () => void) {
        el.empty();
        el.removeClass("mod-warning");
        if (!this.plugin.index.ready) {
            el.setText("Indexing notes…");
            return;
        }
        const { settings } = this.plugin;
        const { days, unlisted } = this.plugin.getMental();
        const withMood = days.filter((d) => d.moods.length > 0).length;
        if (withMood === 0) {
            el.addClass("mod-warning");
            el.setText(
                days.length === 0
                    ? "No journal entries found. Check the journal folder and format on the Journal tab."
                    : `None of your ${days.length} journal entries have a "${settings.moodProperty}" property.`
            );
            return;
        }
        el.setText(`${withMood} of ${days.length} journal entries list a mood.`);
        if (settings.moodIconPath.includes("{mood}")) {
            const missing = settings.moodValues
                .filter((m) => m.name && !this.app.vault.getAbstractFileByPath(normalizePath(moodIconPath(settings.moodIconPath, m.name))))
                .map((m) => m.name);
            if (missing.length > 0) {
                el.createDiv({
                    cls: "mod-warning",
                    text: `Image not found for ${missing.length}: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", …" : ""}.`,
                });
            }
        }
        if (unlisted.size > 0) {
            const warn = el.createDiv({ cls: "mod-warning" });
            warn.appendText("In your notes but not listed (counted as 0): ");
            const sorted = [...unlisted].sort((a, b) => b[1] - a[1]);
            sorted.forEach(([name, n], i) => {
                if (i > 0) warn.appendText(", ");
                const a = warn.createEl("a", { text: `${name} (${n})`, href: "#", attr: { "aria-label": `Add ${name}` } });
                a.addEventListener("click", async (evt) => {
                    evt.preventDefault();
                    settings.moodValues.push({ name, value: 0 });
                    await this.plugin.saveSettings();
                    onAdd ? onAdd() : this.render();
                    this.renderMentalSummary(el, onAdd);
                });
            });
            warn.appendText(". Click one to add it.");
        }
    }

    private renderStatToggles(containerEl: HTMLElement) {
        const { settings } = this.plugin;
        const toggle = <T extends object>(group: T, key: keyof T & string, name: string, desc: string) =>
            new Setting(containerEl)
                .setName(name)
                .setDesc(desc)
                .addToggle((t) =>
                    t.setValue(group[key] as unknown as boolean).onChange(async (value) => {
                        (group as Record<string, unknown>)[key] = value;
                        await this.plugin.saveSettings();
                    })
                );

        new Setting(containerEl).setName("Each symbol").setHeading();
        containerEl.createEl("p", {
            cls: "setting-item-description",
            text: 'The stats page opens from the sidebar\'s "Stats" button or the "Open symbol stats" command.',
        });
        const ss = settings.symbolStats;
        toggle(ss, "inserted", "Insert count", "How many times you've inserted it with the picker or sidebar, and when you last did.");
        toggle(ss, "vaultCount", "Count in vault", "How many times it appears across all your notes.");
        toggle(ss, "lastLogged", "Last logged", "The newest daily note it appears in.");
        toggle(ss, "frequency", "Frequency", "Days logged in the last 30, with bars for each of the last 8 weeks.");
        toggle(ss, "streaks", "Streaks", "Current and longest run of consecutive days.");
        toggle(ss, "weekday", "Weekday pattern", "The weekday it's most often logged on, when there's a clear one.");
        toggle(ss, "recentEntries", "Recent entries", "The latest lines logged with it, with links to their daily notes.");
        new Setting(containerEl)
            .setName("Recent entries to show")
            .addDropdown((d) => {
                for (const n of [1, 2, 3, 5, 10]) d.addOption(String(n), String(n));
                d.setValue(String(settings.recentEntriesCount)).onChange(async (value) => {
                    settings.recentEntriesCount = Number(value);
                    await this.plugin.saveSettings();
                });
            });

        new Setting(containerEl).setName("Journal").setHeading();
        const js = settings.journalStats;
        toggle(js, "overview", "Overview", "Totals at the top: symbols, entries, journal days, insertions.");
        toggle(js, "top", "Most logged / most inserted", "Your top symbols as small chips.");
        toggle(js, "heatmap", "Activity heatmap", "Entries per day over the last year (half a year on narrow screens), for all symbols or one.");
        toggle(js, "trend", "30-day trend", "Biggest changes between the last 30 days and the 30 before.");
        toggle(js, "coverage", "Coverage", "How many daily notes have symbols, and how many per day.");
        toggle(js, "together", "Often logged together", "Pairs of symbols that show up on the same days.");

        new Setting(containerEl).setName("Upkeep").setHeading();
        const up = settings.upkeep;
        toggle(up, "untracked", "Untracked symbols", "Symbols logged in your notes that aren't in the atlas (typos, or new ones to add).");
        toggle(up, "dormant", "Dormant symbols", "Atlas symbols you haven't logged in a while.");
        new Setting(containerEl)
            .setName("Dormant after")
            .setDesc("Days without an entry before a symbol counts as dormant.")
            .addText((text) => {
                text.inputEl.type = "number";
                text.inputEl.min = "1";
                text.setValue(String(settings.dormantDays)).onChange(async (value) => {
                    const n = Math.round(Number(value));
                    if (!Number.isFinite(n) || n < 1) return;
                    settings.dormantDays = n;
                    await this.plugin.saveSettings();
                });
            });
    }
}
