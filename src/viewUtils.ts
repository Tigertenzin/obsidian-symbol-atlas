// Small DOM/navigation helpers shared by the sidebar and the stats page.
import { App, Keymap, PaneType, TFile, UserEvent } from "obsidian";
import type SymbolAtlasPlugin from "../main";
import type { SettingsTabId } from "../main";
import type { SymbolEntry } from "./core";
import { dayNumber, symbolKey } from "./stats";

// Display-only symbol + count chip; the tooltip names the symbol.
export function chip(parent: HTMLElement, s: SymbolEntry, count?: string): HTMLElement {
    const el = parent.createSpan({ cls: "symbol-atlas-chip", attr: { "aria-label": s.name } });
    el.createSpan({ text: s.emoji });
    if (count !== undefined) el.createSpan({ cls: "symbol-atlas-chip-count", text: count });
    return el;
}

// Visible characters in a symbol, so combos like 🧠📺 can get wider buttons.
export function graphemeCount(s: string): number {
    const Segmenter = (Intl as any).Segmenter;
    if (Segmenter) return Array.from(new Segmenter("en", { granularity: "grapheme" }).segment(s)).length;
    return Array.from(s.replace(/\uFE0F|\u200D./gu, "")).length;
}

export function symbolForKey(plugin: SymbolAtlasPlugin, key: string): SymbolEntry | undefined {
    return plugin.settings.symbols.find((s) => symbolKey(s.emoji) === key);
}

export function daysAgo(date: string, today: string): string {
    const n = dayNumber(today) - dayNumber(date);
    if (n <= 0) return "today";
    if (n === 1) return "yesterday";
    return `${n}d ago`;
}

export function openNote(app: App, path: string, line?: number, where: PaneType | false = false) {
    const file = app.vault.getFileByPath(path);
    if (!(file instanceof TFile)) return;
    app.workspace.getLeaf(where).openFile(file, line === undefined ? undefined : { eState: { line } });
}

export function settingsLink(plugin: SymbolAtlasPlugin, parent: HTMLElement, text: string, tab?: SettingsTabId) {
    const a = parent.createEl("a", { text, href: "#" });
    a.addEventListener("click", (evt) => {
        evt.preventDefault();
        plugin.openSettings(tab);
    });
}

// Where to open a note from a page tab: a new tab, unless a modifier asks
// for a split or window. Opening in place would replace the page.
export function paneFor(evt: UserEvent): PaneType {
    const pane = Keymap.isModEvent(evt);
    return typeof pane === "string" ? pane : "tab";
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Wraps every case-insensitive match of `q` in the rendered text in <mark>.
export function highlight(el: HTMLElement, q: string) {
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
