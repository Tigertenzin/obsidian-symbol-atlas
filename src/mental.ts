// State of mind: each journal entry lists a few moods in a frontmatter
// property (e.g. stateOfMind: [Happy, Sigh]). Every mood is worth a few
// points, and a day's score is the baseline plus its moods' points. Pure
// functions only (no Obsidian API), so it's all unit-testable.

// Same day arithmetic as stats.ts, repeated so this file has no runtime
// imports (the tests run it under Node's type stripping).
function dayNumber(date: string): number {
    const [y, m, d] = date.split("-").map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}
const weekdayIndex = (date: string) => (dayNumber(date) + 3) % 7; // 0 = Monday

export interface MoodValue {
    name: string;
    value: number;
}

export interface MoodDay {
    date: string;
    path: string;
    moods: string[]; // as written in the note
    score: number; // baseline + the points of every listed mood
    positive: number; // sum of the positive points
    negative: number; // sum of the negative points (≤ 0)
}

export interface MentalStats {
    days: MoodDay[]; // every journal entry, oldest first
    counts: Map<string, number>; // mood (as configured, or as written if unlisted) -> times logged
    unlisted: Map<string, number>; // moods in notes that aren't in the list -> times logged
}

export const DEFAULT_MOOD_VALUES: MoodValue[] = [
    { name: "Joyous", value: 2 },
    { name: "Determined", value: 1 },
    { name: "Happy", value: 1 },
    { name: "Inspired", value: 1 },
    { name: "Normal", value: 0 },
    { name: "Surprised", value: 0 },
    { name: "Angry", value: -1 },
    { name: "Dizzy", value: -1 },
    { name: "Sad", value: -1 },
    { name: "Shouting", value: -1 },
    { name: "Sigh", value: -1 },
    { name: "Stunned", value: -1 },
    { name: "Teary-Eyed", value: -1 },
    { name: "Worried", value: -1 },
    { name: "Crying", value: -2 },
    { name: "Pain", value: -2 },
];

const moodKey = (s: string) => s.trim().toLowerCase();

// The property's moods: a list or a single value; links lose their brackets.
export function moodValues(raw: unknown): string[] {
    const list = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw];
    const out: string[] = [];
    for (const item of list) {
        if (typeof item !== "string" && typeof item !== "number") continue;
        let s = String(item).trim();
        const link = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/.exec(s);
        if (link) s = (link[2] ?? link[1]).trim();
        if (s) out.push(s);
    }
    return out;
}

// Looks moods up by name, ignoring case and surrounding spaces.
export function moodLookup(values: MoodValue[]): Map<string, MoodValue> {
    const map = new Map<string, MoodValue>();
    for (const v of values) {
        const key = moodKey(v.name);
        if (key && !map.has(key)) map.set(key, v);
    }
    return map;
}

export function scoreDay(
    date: string,
    path: string,
    moods: string[],
    lookup: Map<string, MoodValue>,
    baseline: number
): MoodDay {
    let positive = 0;
    let negative = 0;
    for (const m of moods) {
        const v = lookup.get(moodKey(m))?.value ?? 0;
        if (v > 0) positive += v;
        else negative += v;
    }
    return { date, path, moods, score: baseline + positive + negative, positive, negative };
}

export interface MoodNoteInput {
    date: string;
    path: string;
    moods: string[];
}

export function aggregateMental(notes: MoodNoteInput[], values: MoodValue[], baseline: number): MentalStats {
    const lookup = moodLookup(values);
    const days = notes
        .map((n) => scoreDay(n.date, n.path, n.moods, lookup, baseline))
        .sort((a, b) => a.date.localeCompare(b.date) || a.path.localeCompare(b.path));
    const counts = new Map<string, number>();
    const unlisted = new Map<string, number>();
    for (const d of days) {
        for (const m of d.moods) {
            const known = lookup.get(moodKey(m));
            const name = known?.name ?? m;
            counts.set(name, (counts.get(name) ?? 0) + 1);
            if (!known) unlisted.set(m, (unlisted.get(m) ?? 0) + 1);
        }
    }
    return { days, counts, unlisted };
}

export const logged = (d: MoodDay) => d.moods.length > 0;

// Entries from the last `span` days, today included. `span` 0 = all.
export function withinDays(days: MoodDay[], today: string, span: number): MoodDay[] {
    if (span <= 0) return days.filter((d) => d.date <= today);
    const end = dayNumber(today);
    return days.filter((d) => {
        const ago = end - dayNumber(d.date);
        return ago >= 0 && ago < span;
    });
}

export function average(days: MoodDay[]): number | null {
    if (days.length === 0) return null;
    return days.reduce((s, d) => s + d.score, 0) / days.length;
}

// The "general vibe": the average score of the last week's entries that
// list a mood. Null when none do.
export function recentVibe(days: MoodDay[], today: string, span = 7): number | null {
    return average(withinDays(days, today, span).filter(logged));
}

export interface Bucket {
    key: string; // "YYYY-MM" for months, "0".."6" (Monday first) for weekdays
    average: number;
    days: number;
}

// Average score per month, over entries that list a mood.
export function monthlyAverages(days: MoodDay[]): Bucket[] {
    const sums = new Map<string, { sum: number; n: number }>();
    for (const d of days) {
        if (!logged(d)) continue;
        const key = d.date.slice(0, 7);
        const b = sums.get(key) ?? { sum: 0, n: 0 };
        b.sum += d.score;
        b.n++;
        sums.set(key, b);
    }
    return [...sums]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, b]) => ({ key, average: b.sum / b.n, days: b.n }));
}

// Average score per weekday (Monday first), over entries that list a mood.
export function weekdayAverages(days: MoodDay[]): Bucket[] {
    const sums = Array.from({ length: 7 }, () => ({ sum: 0, n: 0 }));
    for (const d of days) {
        if (!logged(d)) continue;
        const b = sums[weekdayIndex(d.date)];
        b.sum += d.score;
        b.n++;
    }
    return sums.map((b, i) => ({ key: String(i), average: b.n ? b.sum / b.n : 0, days: b.n }));
}

// Image path for a mood, from a pattern with {mood}.
export function moodIconPath(pattern: string, mood: string): string {
    return pattern.trim().replace(/^\/+/, "").split("{mood}").join(mood);
}

export function formatPoints(v: number): string {
    return v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0";
}
