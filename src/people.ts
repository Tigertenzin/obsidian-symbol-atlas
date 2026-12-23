// People: who you connected with on each journal day, from a frontmatter
// list (e.g. PersonalConnections) and from links in "people" paragraphs
// (entries logged with marker symbols such as 🌐). Pure: everything that
// needs the vault is passed in through PeopleResolver.

export interface PersonRef {
    target: string | null; // wiki-link target (path or name), if it's a link
    display: string; // the alias, or the name as written
}

const WIKI_LINK = /\[\[([^\[\]|#^]+)(?:[#^][^\[\]|]*)?(?:\|([^\[\]]*))?\]\]/g;

// One value of the connections property: a plain name ("Sam"), or a link
// ("[[People/Sam Whitfield|Sam]]"), possibly still wrapped in quotes.
export function parseConnection(raw: unknown): PersonRef | null {
    if (typeof raw !== "string") return null;
    const value = raw.trim().replace(/^["']|["']$/g, "").trim();
    if (!value) return null;
    const m = /^\[\[([^\[\]|#^]+)(?:[#^][^\[\]|]*)?(?:\|([^\[\]]*))?\]\]$/.exec(value);
    if (m) {
        const target = m[1].trim();
        const alias = m[2]?.trim();
        return { target, display: alias || lastSegment(target) };
    }
    return { target: null, display: value };
}

// The property's value as a list: YAML lists, a single value, or nothing.
export function connectionValues(value: unknown): string[] {
    if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
    if (typeof value === "string") return [value];
    return [];
}

// Every [[link]] in some markdown.
export function linksIn(text: string): PersonRef[] {
    const out: PersonRef[] = [];
    for (const m of text.matchAll(WIKI_LINK)) {
        const target = m[1].trim();
        out.push({ target, display: m[2]?.trim() || lastSegment(target) });
    }
    return out;
}

const lastSegment = (target: string) => target.split("/").pop()!.replace(/\.md$/i, "").trim();

export interface PeopleNoteInput {
    date: string; // the journal date
    path: string; // the journal entry
    connections: string[]; // raw values of the connections property
    paragraphs: Paragraph[]; // entries logged with a people marker
}

export interface Paragraph {
    path: string;
    line: number;
    token: string; // the marker symbol it was logged with, e.g. 🌐 or 🌐🆙
    text: string;
    marker?: string; // the people symbol it matched, e.g. 🌐 for 🌐🆙
    // Logged with an extra marker (not the main one), so it's only a people
    // paragraph if it mentions someone.
    needsPerson?: boolean;
}

// The people symbols setting as a list: "🌐 🍻" or "🌐, 🍻". The first is the
// main marker.
export function parseMarkers(value: string): string[] {
    return [...new Set(value.split(/[\s,]+/).filter(Boolean))];
}

// Which marker a logged symbol matches (0 is the main one), or -1. A symbol
// starting with a marker matches it, like 🌐🆙 for 🌐; the longest match wins,
// so 🌐🆙 can also be a marker of its own.
export function markerIndex(token: string, markers: string[]): number {
    let best = -1;
    markers.forEach((m, i) => {
        if (token.startsWith(m) && (best < 0 || m.length > markers[best].length)) best = i;
    });
    return best;
}

export interface PeopleResolver {
    // The note a link points to (from `sourcePath`), or null.
    resolve(target: string, sourcePath: string): string | null;
    // The people note with this name (or alias), or null.
    byName(name: string): string | null;
    // Whether a note counts as a person even when only linked from a
    // paragraph (e.g. it's in the people folder).
    isPersonNote(path: string): boolean;
    // A note's display name, and other names it goes by (aliases).
    names(path: string): { name: string; aliases: string[] };
}

export interface PersonDay {
    date: string;
    path: string; // the journal entry (the first one, if several that day)
    listed: boolean; // in the connections property that day
    paragraphs: Paragraph[]; // people paragraphs that mention them
}

export interface Person {
    key: string; // "note:<path>" or "text:<lowercased name>"
    name: string;
    path: string | null; // their note, if they have one
    days: Map<string, PersonDay>;
    firstDate: string | null;
    lastDate: string | null;
}

export interface PeopleStats {
    people: Map<string, Person>;
    dayPeople: Map<string, string[]>; // date -> person keys, in first-seen order
    dayParagraphs: Map<string, Paragraph[]>; // date -> its people paragraphs, minus needsPerson ones that mention no one
}

// Groups everyone you connected with by person. A day counts for someone
// when they're in that day's connections property, or linked (as a people
// note) from one of its people paragraphs. Paragraphs also attach to people
// listed that day whose name appears in them as plain text ("talked with
// mom" for a listed [[Mom]]).
export function aggregatePeople(notes: PeopleNoteInput[], r: PeopleResolver): PeopleStats {
    const people = new Map<string, Person>();
    const dayPeople = new Map<string, string[]>();
    const dayParagraphs = new Map<string, Paragraph[]>();
    const keyFor = (path: string) => `note:${path}`;

    // Notes listed in anyone's connections count as people everywhere.
    const listedNotes = new Set<string>();
    const resolvedConnections = notes.map((n) =>
        n.connections
            .map(parseConnection)
            .filter((c): c is PersonRef => c !== null)
            .map((c) => {
                const path = c.target ? r.resolve(c.target, n.path) : r.byName(c.display);
                if (path) listedNotes.add(path);
                return { ref: c, path };
            })
    );
    const isPerson = (path: string) => listedNotes.has(path) || r.isPersonNote(path);

    const person = (key: string, name: string, path: string | null): Person => {
        let p = people.get(key);
        if (!p) {
            p = { key, name, path, days: new Map(), firstDate: null, lastDate: null };
            people.set(key, p);
        }
        return p;
    };
    const day = (p: Person, n: PeopleNoteInput): PersonDay => {
        let d = p.days.get(n.date);
        if (!d) {
            d = { date: n.date, path: n.path, listed: false, paragraphs: [] };
            p.days.set(n.date, d);
            if (!p.firstDate || n.date < p.firstDate) p.firstDate = n.date;
            if (!p.lastDate || n.date > p.lastDate) p.lastDate = n.date;
            const keys = dayPeople.get(n.date) ?? [];
            if (!keys.includes(p.key)) keys.push(p.key);
            dayPeople.set(n.date, keys);
        }
        return d;
    };
    const addParagraph = (d: PersonDay, para: Paragraph) => {
        if (!d.paragraphs.includes(para)) d.paragraphs.push(para);
    };

    notes.forEach((n, i) => {
        // Listed people, and the names to look for in this day's text.
        const listedToday: { p: Person; names: string[] }[] = [];
        for (const { ref, path } of resolvedConnections[i]) {
            const p = path
                ? person(keyFor(path), r.names(path).name, path)
                : person(`text:${ref.display.toLowerCase()}`, ref.display, null);
            day(p, n).listed = true;
            // "Colin (Liz)" is also looked for as "Colin".
            const names = new Set([ref.display, p.name, ref.display.replace(/\s*\([^)]*\)\s*$/, "")]);
            if (path) for (const a of r.names(path).aliases) names.add(a);
            listedToday.push({ p, names: [...names] });
        }

        const shown: Paragraph[] = [];
        for (const para of n.paragraphs) {
            let mentioned = false;
            for (const link of linksIn(para.text)) {
                const path = r.resolve(link.target!, para.path);
                if (!path || !isPerson(path)) continue;
                addParagraph(day(person(keyFor(path), r.names(path).name, path), n), para);
                mentioned = true;
            }
            for (const { p, names } of listedToday) {
                if (!names.some((name) => mentionsName(para.text, name))) continue;
                addParagraph(day(p, n), para);
                mentioned = true;
            }
            if (mentioned || !para.needsPerson) shown.push(para);
        }
        if (shown.length > 0) dayParagraphs.set(n.date, [...(dayParagraphs.get(n.date) ?? []), ...shown]);
    });

    for (const p of people.values()) {
        for (const d of p.days.values()) d.paragraphs.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
    }
    return { people, dayPeople, dayParagraphs };
}

// Days someone was listed but nothing was written about them.
export const NO_SYMBOL = "none";

// Only the occurrences logged with one marker, or (NO_SYMBOL) only the ones
// with no paragraph. People left with no days are dropped; "" keeps everything.
export function filterPeople(stats: PeopleStats, symbol: string): PeopleStats {
    if (!symbol) return stats;
    const people = new Map<string, Person>();
    const dayPeople = new Map<string, string[]>();
    const dayParagraphs = new Map<string, Paragraph[]>();
    const matching = (paras: Paragraph[]) => paras.filter((p) => p.marker === symbol);

    for (const p of stats.people.values()) {
        const days = new Map<string, PersonDay>();
        for (const [date, d] of p.days) {
            const paragraphs = matching(d.paragraphs);
            const keep = symbol === NO_SYMBOL ? d.paragraphs.length === 0 : paragraphs.length > 0;
            if (keep) days.set(date, { ...d, paragraphs });
        }
        if (days.size === 0) continue;
        const dates = [...days.keys()].sort();
        people.set(p.key, { ...p, days, firstDate: dates[0], lastDate: dates[dates.length - 1] });
    }
    for (const [date, keys] of stats.dayPeople) {
        const kept = keys.filter((k) => people.get(k)?.days.has(date));
        const paragraphs = matching(stats.dayParagraphs.get(date) ?? []);
        if (paragraphs.length > 0) dayParagraphs.set(date, paragraphs);
        // A paragraph that mentions no one still shows on its day.
        if (kept.length > 0 || paragraphs.length > 0) dayPeople.set(date, kept);
    }
    return { people, dayPeople, dayParagraphs };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Whether `name` appears in `text` as a whole word (or words), ignoring case.
// Text inside links counts too, since a link's alias is what you wrote.
export function mentionsName(text: string, name: string): boolean {
    const n = name.trim();
    if (n.length < 2) return false;
    return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(n)}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

// The image path for an icon value, from a template like
// "Icons/{icon}_normal.png". Without "{icon}", the value is used as is.
export function iconPath(template: string, value: string): string {
    const v = value.trim();
    const t = template.trim();
    if (!t || !t.includes("{icon}")) return v;
    return t.split("{icon}").join(v);
}

// Types from a note's tags: with prefix "person/", "#person/MIT" is "MIT".
export function personTypes(tags: string[], prefix: string): string[] {
    const p = prefix.trim().replace(/^#/, "").toLowerCase();
    if (!p) return [];
    const out = new Set<string>();
    for (const raw of tags) {
        const tag = raw.replace(/^#/, "");
        if (tag.toLowerCase().startsWith(p) && tag.length > p.length) out.add(tag.slice(p.length));
    }
    return [...out].sort((a, b) => a.localeCompare(b));
}
