// Creating and opening journal entries, independently of the Daily notes
// core plugin: Daily Journal Atlas uses its own folder, filename format and
// template, so Daily notes (or Periodic Notes) stay free for other notes.
import { Notice, PaneType, TFile, moment, normalizePath } from "obsidian";
import type SymbolAtlasPlugin from "../main";
import { fillTemplate } from "./journalTemplate";
import { formatJournalDate, journalDater, localToday } from "./stats";

const trimSlashes = (s: string) => s.trim().replace(/^\/+|\/+$/g, "");

// Where a new entry for `date` is created: the new-entry folder (or the
// journal folder), named with the journal filename format.
export function newEntryPath(plugin: SymbolAtlasPlugin, date: string): string {
    const { journalNewFolder, journalFolder, journalDateFormat } = plugin.settings;
    const folder = trimSlashes(journalNewFolder) || trimSlashes(journalFolder);
    const name = formatJournalDate(journalDateFormat, date);
    return normalizePath(folder ? `${folder}/${name}.md` : `${name}.md`);
}

// Whether entries created where newEntryPath() puts them will be read back
// as journal entries (folder inside the journal folder, format parseable).
export function newEntriesAreRecognized(plugin: SymbolAtlasPlugin, date = localToday()): boolean {
    const { journalFolder, journalDateFormat } = plugin.settings;
    return journalDater(journalFolder, journalDateFormat)(newEntryPath(plugin, date)) === date;
}

// The existing entry for a date: at its usual path, or anywhere in the
// journal folder whose name gives that date.
export function findEntry(plugin: SymbolAtlasPlugin, date: string): TFile | null {
    const { vault } = plugin.app;
    const direct = vault.getFileByPath(newEntryPath(plugin, date));
    if (direct) return direct;
    const indexed = plugin.getStats().journalPaths.get(date);
    return indexed ? vault.getFileByPath(indexed) : null;
}

async function ensureFolder(plugin: SymbolAtlasPlugin, path: string) {
    const { vault } = plugin.app;
    const parts = path.split("/").slice(0, -1);
    let current = "";
    for (const part of parts) {
        current = current ? `${current}/${part}` : part;
        if (!vault.getAbstractFileByPath(current)) await vault.createFolder(current);
    }
}

async function templateContent(plugin: SymbolAtlasPlugin, date: string, title: string): Promise<string> {
    const templatePath = trimSlashes(plugin.settings.journalTemplate);
    if (!templatePath) return "";
    const { vault, metadataCache } = plugin.app;
    const file =
        vault.getFileByPath(normalizePath(templatePath)) ??
        vault.getFileByPath(normalizePath(`${templatePath}.md`)) ??
        metadataCache.getFirstLinkpathDest(templatePath, "");
    if (!file) {
        new Notice(`Daily Journal Atlas: journal template "${templatePath}" not found; created an empty entry.`);
        return "";
    }
    const template = await vault.cachedRead(file);
    return fillTemplate(template, {
        title,
        date,
        formatDate: (d, format, offset) => {
            const m = moment(d, "YYYY-MM-DD");
            if (offset) m.add(offset.amount, offset.unit);
            return m.format(format);
        },
        formatNow: (format) => moment().format(format),
    });
}

export async function createEntry(plugin: SymbolAtlasPlugin, date: string): Promise<TFile> {
    const path = newEntryPath(plugin, date);
    await ensureFolder(plugin, path);
    const title = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
    // With no template the note starts empty, which lets other plugins'
    // new-file hooks (e.g. a Templater folder template) fill it in.
    return plugin.app.vault.create(path, await templateContent(plugin, date, title));
}

// Opens the entry for `date`, creating it first if needed (after asking,
// when `confirm` is set and `ask` is given).
export async function openEntry(
    plugin: SymbolAtlasPlugin,
    date: string,
    options: { pane?: PaneType | false; ask?: (path: string) => Promise<boolean> } = {}
): Promise<TFile | null> {
    let file = findEntry(plugin, date);
    if (!file) {
        if (options.ask && !(await options.ask(newEntryPath(plugin, date)))) return null;
        try {
            file = await createEntry(plugin, date);
        } catch (e) {
            console.error("Daily Journal Atlas: couldn't create journal entry", e);
            new Notice(`Daily Journal Atlas: couldn't create the journal entry: ${e instanceof Error ? e.message : e}`);
            return null;
        }
    }
    const leaf = plugin.app.workspace.getLeaf(options.pane ?? false);
    await leaf.openFile(file);
    plugin.app.workspace.setActiveLeaf(leaf, { focus: true });
    return file;
}

// The existing entry before/after `date` (by date), if any.
export function adjacentEntry(plugin: SymbolAtlasPlugin, date: string, direction: -1 | 1): string | null {
    const dates = [...plugin.getStats().journalPaths.keys()].sort();
    if (direction > 0) return dates.find((d) => d > date) ?? null;
    for (let i = dates.length - 1; i >= 0; i--) if (dates[i] < date) return dates[i];
    return null;
}

// The journal date of the note open in the editor, if it's an entry.
export function activeEntryDate(plugin: SymbolAtlasPlugin): string | null {
    const file = plugin.app.workspace.getActiveFile();
    if (!file) return null;
    const { journalFolder, journalDateFormat } = plugin.settings;
    return journalDater(journalFolder, journalDateFormat)(file.path);
}
