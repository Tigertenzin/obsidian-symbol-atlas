// Builds PeopleStats from the vault: journal entries from the symbol index,
// the connections property from the metadata cache, and people notes from
// the people folder. Also finds each person's icon image.
import { TFile, getAllTags, normalizePath, parseFrontMatterAliases } from "obsidian";
import type SymbolAtlasPlugin from "../main";
import { Paragraph, PeopleNoteInput, PeopleResolver, PeopleStats, aggregatePeople, connectionValues, iconPath, markerIndex, parseMarkers, personTypes } from "./people";
import { journalDater, symbolKey } from "./stats";

const trimSlashes = (s: string) => s.trim().replace(/^\/+|\/+$/g, "");

export function inPeopleFolder(plugin: SymbolAtlasPlugin, path: string): boolean {
    const folder = trimSlashes(plugin.settings.peopleFolder);
    return !!folder && path.toLowerCase().startsWith(`${folder.toLowerCase()}/`);
}

// The people symbols from the settings, main one first.
export function peopleMarkers(plugin: SymbolAtlasPlugin): string[] {
    return parseMarkers(symbolKey(plugin.settings.peopleMarker));
}

export function buildPeople(plugin: SymbolAtlasPlugin): PeopleStats {
    const { settings, app } = plugin;
    const { vault, metadataCache } = app;
    const dateOf = journalDater(settings.journalFolder, settings.journalDateFormat);
    const markers = peopleMarkers(plugin);
    const property = settings.peopleProperty.trim();

    const inputs: PeopleNoteInput[] = [];
    for (const note of plugin.index.entries()) {
        const date = dateOf(note.path);
        if (!date) continue;
        const fm = property ? metadataCache.getCache(note.path)?.frontmatter : undefined;
        const paragraphs: Paragraph[] = [];
        for (const h of note.hits) {
            const i = markerIndex(h.token, markers);
            if (i < 0) continue;
            paragraphs.push({ path: note.path, line: h.line, token: h.token, text: h.text, marker: markers[i], needsPerson: i > 0 });
        }
        inputs.push({ date, path: note.path, connections: connectionValues(fm?.[property]), paragraphs });
    }
    inputs.sort((a, b) => a.date.localeCompare(b.date) || a.path.localeCompare(b.path));

    // People notes by name and alias, for plain names in the property.
    const byName = new Map<string, string>();
    const folder = trimSlashes(settings.peopleFolder);
    if (folder) {
        for (const f of vault.getMarkdownFiles()) {
            if (!inPeopleFolder(plugin, f.path)) continue;
            const key = f.basename.toLowerCase();
            if (!byName.has(key)) byName.set(key, f.path);
            for (const a of aliasesOf(plugin, f.path)) {
                if (!byName.has(a.toLowerCase())) byName.set(a.toLowerCase(), f.path);
            }
        }
    }

    const resolver: PeopleResolver = {
        resolve: (target, source) => {
            const f = metadataCache.getFirstLinkpathDest(target, source);
            return f && f.extension === "md" ? f.path : null;
        },
        byName: (name) => byName.get(name.trim().toLowerCase()) ?? null,
        isPersonNote: (path) => inPeopleFolder(plugin, path),
        names: (path) => ({
            name: path.split("/").pop()!.replace(/\.md$/i, ""),
            aliases: aliasesOf(plugin, path),
        }),
    };
    return aggregatePeople(inputs, resolver);
}

function aliasesOf(plugin: SymbolAtlasPlugin, path: string): string[] {
    const fm = plugin.app.metadataCache.getCache(path)?.frontmatter;
    return parseFrontMatterAliases(fm) ?? [];
}

// The person's types, from tags under the type prefix (e.g. person/MIT).
export function typesOf(plugin: SymbolAtlasPlugin, path: string | null): string[] {
    if (!path) return [];
    const cache = plugin.app.metadataCache.getCache(path);
    return cache ? personTypes(getAllTags(cache) ?? [], plugin.settings.peopleTypePrefix) : [];
}

export interface PersonIcon {
    value: string; // the icon property's value
    file: TFile | null; // the image, if it was found
}

// The icon property's value for a person note, and its image file.
export function iconOf(plugin: SymbolAtlasPlugin, path: string | null): PersonIcon | null {
    const prop = plugin.settings.peopleIconProperty.trim();
    if (!path || !prop) return null;
    const { metadataCache, vault } = plugin.app;
    let raw = metadataCache.getCache(path)?.frontmatter?.[prop];
    if (Array.isArray(raw)) raw = raw[0];
    if (typeof raw !== "string" || !raw.trim()) return null;
    const value = raw.trim();

    // A link or path to the image itself, e.g. "[[breloom.png]]".
    const link = /^!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(value);
    if (link) return { value: link[1], file: imageFile(metadataCache.getFirstLinkpathDest(link[1], path)) };

    const candidate = iconPath(plugin.settings.peopleIconPath, value);
    const file =
        imageFile(vault.getFileByPath(normalizePath(candidate))) ??
        imageFile(metadataCache.getFirstLinkpathDest(candidate, path));
    return { value, file };
}

const IMAGE = /^(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const imageFile = (f: TFile | null) => (f && IMAGE.test(f.extension) ? f : null);

// Fills `el` with the person's icon: their image, the icon name when the
// image is missing, or a generic person glyph.
export function renderAvatar(plugin: SymbolAtlasPlugin, el: HTMLElement, path: string | null, name: string) {
    el.empty();
    el.addClass("symbol-atlas-avatar");
    const icon = iconOf(plugin, path);
    if (icon?.file) {
        el.createEl("img", {
            attr: { src: plugin.app.vault.getResourcePath(icon.file), alt: icon.value, loading: "lazy", draggable: "false" },
        });
        return;
    }
    const initial = name.trim().match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "?";
    el.createSpan({ cls: "symbol-atlas-avatar-initial", text: initial });
    if (icon) el.setAttribute("aria-label", `Icon "${icon.value}" not found`);
}
