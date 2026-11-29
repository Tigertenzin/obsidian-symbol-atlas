// Journal statistics: finding symbol entries in notes, dating daily notes
// from their file names, and aggregating both into the numbers the sidebar
// shows. Pure functions only (no Obsidian API), so it's all unit-testable.
import type { SymbolEntry } from "./core";

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

// Dates are handled as "YYYY-MM-DD" strings (sortable, timezone-free) and
// converted to whole day numbers for arithmetic.
export function dayNumber(date: string): number {
    const [y, m, d] = date.split("-").map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function dateFromDayNumber(n: number): string {
    return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

export function localToday(now = new Date()): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// 0 = Monday … 6 = Sunday.
export function weekdayIndex(date: string): number {
    return (dayNumber(date) + 3) % 7; // 1970-01-01 was a Thursday
}

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function formatShortDate(date: string, today?: string): string {
    const [y, m, d] = date.split("-").map(Number);
    const base = `${MONTHS[m - 1].slice(0, 3)} ${d}`;
    return today && today.slice(0, 4) === date.slice(0, 4) ? base : `${base}, ${y}`;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Field = "year" | "year2" | "month" | "monthName" | "day" | "ignore";

// Moment.js-style tokens, longest first so "MMMM" wins over "MM".
const TOKENS: [string, string, Field][] = [
    ["YYYY", "(\\d{4})", "year"],
    ["YY", "(\\d{2})", "year2"],
    ["MMMM", `(${MONTHS.join("|")})`, "monthName"],
    ["MMM", `(${MONTHS.map((m) => m.slice(0, 3)).join("|")})`, "monthName"],
    ["MM", "(\\d{2})", "month"],
    ["M", "(\\d{1,2})", "month"],
    ["Do", "(\\d{1,2})(?:st|nd|rd|th)", "day"],
    ["DD", "(\\d{2})", "day"],
    ["D", "(\\d{1,2})", "day"],
    ["dddd", `(${WEEKDAYS.join("|")})`, "ignore"],
    ["ddd", `(${WEEKDAYS.map((d) => d.slice(0, 3)).join("|")})`, "ignore"],
    ["dd", `(${WEEKDAYS.map((d) => d.slice(0, 2)).join("|")})`, "ignore"],
];

// Turns a moment-style date format (the same syntax as Obsidian's Daily
// Notes plugin, e.g. "YYYY-MM-DD" or "[Journal] YYYY-MM-DD ddd") into a
// function that pulls the date out of a note name, returning "YYYY-MM-DD"
// or null when the name doesn't fit the format or isn't a real date.
// Text in [brackets] is matched literally; so is anything that isn't a
// token. Matching is case-insensitive and must cover the whole name.
export function compileDateFormat(format: string): ((name: string) => string | null) | null {
    if (!format.trim()) return null;
    let pattern = "";
    const fields: Field[] = [];
    let i = 0;
    outer: while (i < format.length) {
        if (format[i] === "[") {
            const end = format.indexOf("]", i);
            if (end !== -1) {
                pattern += escapeRe(format.slice(i + 1, end));
                i = end + 1;
                continue;
            }
        }
        for (const [tok, re, field] of TOKENS) {
            if (format.startsWith(tok, i)) {
                pattern += re;
                fields.push(field);
                i += tok.length;
                continue outer;
            }
        }
        pattern += escapeRe(format[i]);
        i++;
    }
    if (!fields.includes("year") && !fields.includes("year2")) return null;
    if (!fields.includes("month") && !fields.includes("monthName")) return null;
    if (!fields.includes("day")) return null;

    const re = new RegExp(`^${pattern}$`, "i");
    return (name: string) => {
        const m = re.exec(name.trim());
        if (!m) return null;
        let y = 0;
        let mo = 0;
        let d = 0;
        fields.forEach((field, idx) => {
            const v = m[idx + 1];
            if (field === "year") y = Number(v);
            else if (field === "year2") y = 2000 + Number(v);
            else if (field === "month") mo = Number(v);
            else if (field === "monthName")
                mo = MONTHS.findIndex((n) => n.toLowerCase().startsWith(v.toLowerCase().slice(0, 3))) + 1;
            else if (field === "day") d = Number(v);
        });
        const date = new Date(Date.UTC(y, mo - 1, d));
        if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) {
            return null; // e.g. Feb 30
        }
        return date.toISOString().slice(0, 10);
    };
}

// The inverse of compileDateFormat: a "YYYY-MM-DD" date as a note name in
// `format`. Uses the same tokens and [bracket] rules as the parser, so a
// name made here always parses back to the same date.
export function formatJournalDate(format: string, date: string): string {
    const [y, m, d] = date.split("-").map(Number);
    const weekday = WEEKDAYS[weekdayIndex(date)];
    const pad = (n: number) => String(n).padStart(2, "0");
    const ordinal = (n: number) => {
        const t = n % 100;
        if (t >= 11 && t <= 13) return `${n}th`;
        return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
    };
    const values: Record<string, string> = {
        YYYY: String(y).padStart(4, "0"),
        YY: pad(y % 100),
        MMMM: MONTHS[m - 1],
        MMM: MONTHS[m - 1].slice(0, 3),
        MM: pad(m),
        M: String(m),
        Do: ordinal(d),
        DD: pad(d),
        D: String(d),
        dddd: weekday,
        ddd: weekday.slice(0, 3),
        dd: weekday.slice(0, 2),
    };
    let out = "";
    let i = 0;
    outer: while (i < format.length) {
        if (format[i] === "[") {
            const end = format.indexOf("]", i);
            if (end !== -1) {
                out += format.slice(i + 1, end);
                i = end + 1;
                continue;
            }
        }
        for (const [tok] of TOKENS) {
            if (format.startsWith(tok, i)) {
                out += values[tok];
                i += tok.length;
                continue outer;
            }
        }
        out += format[i];
        i++;
    }
    return out;
}

export const MONTH_NAMES = MONTHS;

// Builds the path -> date lookup for daily notes: a note counts when it's
// inside `folder` (any depth; "" means the whole vault) and its name — or,
// for formats containing "/", its path below the folder — fits `format`.
export function journalDater(folder: string, format: string): (path: string) => string | null {
    const parse = compileDateFormat(format);
    if (!parse) return () => null;
    const prefix = folder.replace(/^\/+|\/+$/g, "");
    const byPath = format.includes("/");
    return (path: string) => {
        if (!/\.md$/i.test(path)) return null;
        if (prefix && !path.startsWith(`${prefix}/`)) return null;
        const rel = (prefix ? path.slice(prefix.length + 1) : path).replace(/\.md$/i, "");
        return parse(byPath ? rel : rel.slice(rel.lastIndexOf("/") + 1));
    };
}

// ---------------------------------------------------------------------------
// Finding entries in notes
// ---------------------------------------------------------------------------

// The form a symbol is compared in: NFC, without the emoji variation
// selector (U+FE0F), so "⭐" and "⭐️" are the same symbol.
export function symbolKey(s: string): string {
    return s.normalize("NFC").replace(/️/g, "").trim();
}

const PICTOGRAPHIC = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const EMOJI_RUN =
    /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|‍|️|⃣)*/gu;
const WORDISH = /^[\p{L}\p{N}_-]+$/u;
const MARKUP_EDGES = /^[*_~=`"'([{<>]+|[*_~=`"')\]}>]+$/g;
const MAX_ENTRY_TEXT = 2000;
const MAX_CONTINUATION_LINES = 30;
// Lines that start something new rather than continuing an entry: list
// items, headings, code fences, rules, block quotes and table rows.
const BLOCK_START = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|```|~~~|>|\||-{3,}\s*$|\*{3,}\s*$)/;

export interface TokenHit {
    token: string; // symbolKey() of what was logged, e.g. "🧭"
    raw?: string; // as written, when that differs from token (e.g. "🌧️" vs "🌧")
    line: number; // 0-based
    // What follows it, e.g. "tired but okay": the rest of the line, plus any
    // plain continuation lines below it (joined with "\n") when it's the
    // last entry on its line.
    text: string;
}

// Finds every logged symbol in a note. With a suffix like "::", an entry is
// "<symbol><suffix>": the symbol is the whole run of non-space characters
// right before the suffix (so "🧠📺::" is 🧠📺, never 📺 or 🧠), which also
// works for non-emoji symbols. Plain word fields such as Dataview's
// "mood:: good" are skipped. With no suffix, every run of emoji counts.
export function extractTokens(content: string, suffix: string): TokenHit[] {
    const hits: TokenHit[] = [];
    const sfx = suffix.trim();
    const lines = content.split(/\r?\n/);
    const perLine = lines.map((line) => findOnLine(line, sfx));
    // A line opening with any "<word><suffix>" field (e.g. "mood:: fine")
    // is a new item, not part of the entry above it.
    const fieldStart = sfx ? new RegExp(`^\\s*\\S+${escapeRe(sfx)}`) : null;
    perLine.forEach((found, lineNo) => {
        const line = lines[lineNo];
        found.forEach((f, idx) => {
            const last = idx + 1 === found.length;
            const stop = last ? line.length : found[idx + 1].start;
            let text = line.slice(f.end, stop).trim();
            if (last && sfx) {
                // Continuation: following plain lines, up to a blank line,
                // the next entry, or anything that starts a new block.
                for (let j = lineNo + 1; j < lines.length && j <= lineNo + MAX_CONTINUATION_LINES; j++) {
                    const next = lines[j];
                    if (!next.trim() || BLOCK_START.test(next) || perLine[j].length > 0 || fieldStart!.test(next)) break;
                    text += `\n${next.trim()}`;
                    if (text.length >= MAX_ENTRY_TEXT) break;
                }
                text = text.trim();
            }
            const hit: TokenHit = { token: f.token, line: lineNo, text: text.slice(0, MAX_ENTRY_TEXT) };
            if (f.raw !== f.token) hit.raw = f.raw;
            hits.push(hit);
        });
    });
    return hits;
}

interface Found {
    token: string;
    raw: string;
    start: number;
    end: number;
}

function findOnLine(line: string, sfx: string): Found[] {
    const found: Found[] = [];
    if (sfx) {
        let from = 0;
        for (;;) {
            const at = line.indexOf(sfx, from);
            if (at === -1) break;
            from = at + sfx.length;
            let start = at;
            while (start > 0 && !/\s/.test(line[start - 1])) start--;
            const raw = line.slice(start, at).replace(MARKUP_EDGES, "").trim();
            const token = symbolKey(raw);
            if (!token || WORDISH.test(token)) continue;
            found.push({ token, raw, start, end: at + sfx.length });
        }
    } else {
        EMOJI_RUN.lastIndex = 0;
        for (let m = EMOJI_RUN.exec(line); m; m = EMOJI_RUN.exec(line)) {
            const token = symbolKey(m[0]);
            if (token) found.push({ token, raw: m[0], start: m.index, end: m.index + m[0].length });
        }
    }
    return found;
}

export function isPictographic(token: string): boolean {
    return PICTOGRAPHIC.test(token);
}

// Counts the words in a note the way you'd count what you wrote: YAML
// frontmatter, code blocks (e.g. dataviewjs), comments and link targets are
// left out, and so are symbols (Obsidian's status bar counts each "🧭::" as a
// word). Each CJK character counts as a word, like Obsidian's own count.
export function countWords(content: string): number {
    const text = content
        .replace(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/, "")
        .replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[ \t]*$/gm, "")
        .replace(/%%[\s\S]*?%%/g, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/!?\[\[([^\]|]*\|)?([^\]]*)\]\]/g, " $2 ")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, " $1 ");
    const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0;
    const words =
        text
            .replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, " ")
            .match(/[\p{L}\p{N}](?:[\p{L}\p{N}\p{M}]|['’_-](?=[\p{L}\p{N}])|(?<=\p{N})[.,](?=\p{N}))*/gu)?.length ?? 0;
    return words + cjk;
}

// Counts words exactly the way the Calendar plugin does for its dots (its
// getWordCount, MIT licensed, Liam Cain): the whole file, frontmatter
// included, where any run of letters, hyphens or digits is a word. It counts
// more than countWords; the calendar uses it so its dots match that plugin's.
// Kept as is, quirks included: the CJK part isn't a character class, so it
// only matches that literal text and Han characters aren't counted.
const CALENDAR_LETTERS = /A-Za-z\u00AA\u00B5\u00BA\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02C1\u02C6-\u02D1\u02E0-\u02E4\u02EC\u02EE\u0370-\u0374\u0376\u0377\u037A-\u037D\u037F\u0386\u0388-\u038A\u038C\u038E-\u03A1\u03A3-\u03F5\u03F7-\u0481\u048A-\u052F\u0531-\u0556\u0559\u0561-\u0587\u05D0-\u05EA\u05F0-\u05F2\u0620-\u064A\u066E\u066F\u0671-\u06D3\u06D5\u06E5\u06E6\u06EE\u06EF\u06FA-\u06FC\u06FF\u0710\u0712-\u072F\u074D-\u07A5\u07B1\u07CA-\u07EA\u07F4\u07F5\u07FA\u0800-\u0815\u081A\u0824\u0828\u0840-\u0858\u08A0-\u08B4\u0904-\u0939\u093D\u0950\u0958-\u0961\u0971-\u0980\u0985-\u098C\u098F\u0990\u0993-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09BD\u09CE\u09DC\u09DD\u09DF-\u09E1\u09F0\u09F1\u0A05-\u0A0A\u0A0F\u0A10\u0A13-\u0A28\u0A2A-\u0A30\u0A32\u0A33\u0A35\u0A36\u0A38\u0A39\u0A59-\u0A5C\u0A5E\u0A72-\u0A74\u0A85-\u0A8D\u0A8F-\u0A91\u0A93-\u0AA8\u0AAA-\u0AB0\u0AB2\u0AB3\u0AB5-\u0AB9\u0ABD\u0AD0\u0AE0\u0AE1\u0AF9\u0B05-\u0B0C\u0B0F\u0B10\u0B13-\u0B28\u0B2A-\u0B30\u0B32\u0B33\u0B35-\u0B39\u0B3D\u0B5C\u0B5D\u0B5F-\u0B61\u0B71\u0B83\u0B85-\u0B8A\u0B8E-\u0B90\u0B92-\u0B95\u0B99\u0B9A\u0B9C\u0B9E\u0B9F\u0BA3\u0BA4\u0BA8-\u0BAA\u0BAE-\u0BB9\u0BD0\u0C05-\u0C0C\u0C0E-\u0C10\u0C12-\u0C28\u0C2A-\u0C39\u0C3D\u0C58-\u0C5A\u0C60\u0C61\u0C85-\u0C8C\u0C8E-\u0C90\u0C92-\u0CA8\u0CAA-\u0CB3\u0CB5-\u0CB9\u0CBD\u0CDE\u0CE0\u0CE1\u0CF1\u0CF2\u0D05-\u0D0C\u0D0E-\u0D10\u0D12-\u0D3A\u0D3D\u0D4E\u0D5F-\u0D61\u0D7A-\u0D7F\u0D85-\u0D96\u0D9A-\u0DB1\u0DB3-\u0DBB\u0DBD\u0DC0-\u0DC6\u0E01-\u0E30\u0E32\u0E33\u0E40-\u0E46\u0E81\u0E82\u0E84\u0E87\u0E88\u0E8A\u0E8D\u0E94-\u0E97\u0E99-\u0E9F\u0EA1-\u0EA3\u0EA5\u0EA7\u0EAA\u0EAB\u0EAD-\u0EB0\u0EB2\u0EB3\u0EBD\u0EC0-\u0EC4\u0EC6\u0EDC-\u0EDF\u0F00\u0F40-\u0F47\u0F49-\u0F6C\u0F88-\u0F8C\u1000-\u102A\u103F\u1050-\u1055\u105A-\u105D\u1061\u1065\u1066\u106E-\u1070\u1075-\u1081\u108E\u10A0-\u10C5\u10C7\u10CD\u10D0-\u10FA\u10FC-\u1248\u124A-\u124D\u1250-\u1256\u1258\u125A-\u125D\u1260-\u1288\u128A-\u128D\u1290-\u12B0\u12B2-\u12B5\u12B8-\u12BE\u12C0\u12C2-\u12C5\u12C8-\u12D6\u12D8-\u1310\u1312-\u1315\u1318-\u135A\u1380-\u138F\u13A0-\u13F5\u13F8-\u13FD\u1401-\u166C\u166F-\u167F\u1681-\u169A\u16A0-\u16EA\u16F1-\u16F8\u1700-\u170C\u170E-\u1711\u1720-\u1731\u1740-\u1751\u1760-\u176C\u176E-\u1770\u1780-\u17B3\u17D7\u17DC\u1820-\u1877\u1880-\u18A8\u18AA\u18B0-\u18F5\u1900-\u191E\u1950-\u196D\u1970-\u1974\u1980-\u19AB\u19B0-\u19C9\u1A00-\u1A16\u1A20-\u1A54\u1AA7\u1B05-\u1B33\u1B45-\u1B4B\u1B83-\u1BA0\u1BAE\u1BAF\u1BBA-\u1BE5\u1C00-\u1C23\u1C4D-\u1C4F\u1C5A-\u1C7D\u1CE9-\u1CEC\u1CEE-\u1CF1\u1CF5\u1CF6\u1D00-\u1DBF\u1E00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2071\u207F\u2090-\u209C\u2102\u2107\u210A-\u2113\u2115\u2119-\u211D\u2124\u2126\u2128\u212A-\u212D\u212F-\u2139\u213C-\u213F\u2145-\u2149\u214E\u2183\u2184\u2C00-\u2C2E\u2C30-\u2C5E\u2C60-\u2CE4\u2CEB-\u2CEE\u2CF2\u2CF3\u2D00-\u2D25\u2D27\u2D2D\u2D30-\u2D67\u2D6F\u2D80-\u2D96\u2DA0-\u2DA6\u2DA8-\u2DAE\u2DB0-\u2DB6\u2DB8-\u2DBE\u2DC0-\u2DC6\u2DC8-\u2DCE\u2DD0-\u2DD6\u2DD8-\u2DDE\u2E2F\u3005\u3006\u3031-\u3035\u303B\u303C\u3105-\u312D\u3131-\u318E\u31A0-\u31BA\u31F0-\u31FF\u3400-\u4DB5\uA000-\uA48C\uA4D0-\uA4FD\uA500-\uA60C\uA610-\uA61F\uA62A\uA62B\uA640-\uA66E\uA67F-\uA69D\uA6A0-\uA6E5\uA717-\uA71F\uA722-\uA788\uA78B-\uA7AD\uA7B0-\uA7B7\uA7F7-\uA801\uA803-\uA805\uA807-\uA80A\uA80C-\uA822\uA840-\uA873\uA882-\uA8B3\uA8F2-\uA8F7\uA8FB\uA8FD\uA90A-\uA925\uA930-\uA946\uA960-\uA97C\uA984-\uA9B2\uA9CF\uA9E0-\uA9E4\uA9E6-\uA9EF\uA9FA-\uA9FE\uAA00-\uAA28\uAA40-\uAA42\uAA44-\uAA4B\uAA60-\uAA76\uAA7A\uAA7E-\uAAAF\uAAB1\uAAB5\uAAB6\uAAB9-\uAABD\uAAC0\uAAC2\uAADB-\uAADD\uAAE0-\uAAEA\uAAF2-\uAAF4\uAB01-\uAB06\uAB09-\uAB0E\uAB11-\uAB16\uAB20-\uAB26\uAB28-\uAB2E\uAB30-\uAB5A\uAB5C-\uAB65\uAB70-\uABE2\uAC00-\uD7A3\uD7B0-\uD7C6\uD7CB-\uD7FB\uF900-\uFA6D\uFA70-\uFAD9\uFB00-\uFB06\uFB13-\uFB17\uFB1D\uFB1F-\uFB28\uFB2A-\uFB36\uFB38-\uFB3C\uFB3E\uFB40\uFB41\uFB43\uFB44\uFB46-\uFBB1\uFBD3-\uFD3D\uFD50-\uFD8F\uFD92-\uFDC7\uFDF0-\uFDFB\uFE70-\uFE74\uFE76-\uFEFC\uFF21-\uFF3A\uFF41-\uFF5A\uFF66-\uFFBE\uFFC2-\uFFC7\uFFCA-\uFFCF\uFFD2-\uFFD7\uFFDA-\uFFDC/.source;
const CALENDAR_CJK = /\u3041-\u3096\u309D-\u309F\u30A1-\u30FA\u30FC-\u30FF\u4E00-\u9FD5/.source;
const CALENDAR_WORD = new RegExp(
    [`(?:[0-9]+(?:(?:,|\\.)[0-9]+)*|[\\-${CALENDAR_LETTERS}])+`, CALENDAR_CJK].join("|"),
    "g"
);

export function calendarWordCount(content: string): number {
    return content.match(CALENDAR_WORD)?.length ?? 0;
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

export interface IndexedNote {
    path: string;
    hits: TokenHit[];
    words?: number;
    dotWords?: number; // calendarWordCount, for the calendar's dots
}

export interface Entry {
    date: string;
    path: string;
    line: number;
    text: string;
}

export interface SymbolStats {
    total: number; // every occurrence in the vault (journal or not)
    notes: number; // notes containing it
    days: Map<string, number>; // journal date -> occurrences that day
    lastDate: string | null;
    entries: Entry[]; // every journal entry, newest first
    recent: Entry[]; // the newest few of `entries`
    undated: Mention[]; // entries in notes that aren't daily notes, by path
}

// An entry anywhere in the vault; date is null outside daily notes.
export interface Mention {
    date: string | null;
    path: string;
    line: number;
    text: string;
}

export interface Streaks {
    current: number; // consecutive days up to today (or yesterday, if today isn't logged yet)
    longest: number;
}

export interface WeekdayLean {
    weekday: number; // 0 = Monday
    share: number; // 0..1 of logged days that fall on it
}

export interface CoOccurrence {
    a: string; // symbol keys
    b: string;
    days: number;
}

export interface Untracked {
    token: string;
    display: string; // as first written in a note, variation selector intact
    total: number;
    notes: number;
    lastPath: string;
    lastDate: string | null;
}

export interface JournalStats {
    bySymbol: Map<string, SymbolStats>; // keyed by symbolKey(entry.emoji)
    journalDates: Set<string>; // every daily note's date, symbols or not
    journalPaths: Map<string, string>; // date -> its daily note (shortest path if several)
    dayTotals: Map<string, number>; // journal date -> all symbol occurrences
    daySymbols: Map<string, Set<string>>; // journal date -> symbol keys logged
    dayWords: Map<string, number>; // journal date -> words written in its daily note(s)
    dayDotWords: Map<string, number>; // journal date -> words as the Calendar plugin counts them
    untracked: Untracked[];
    indexedNotes: number;
}

const RECENT_LIMIT = 10;

// Rolls an index of notes up into per-symbol and whole-journal numbers.
// Only symbols in the atlas are counted as symbols; any other pictographic
// token becomes an "untracked" upkeep item.
export function aggregate(
    notes: IndexedNote[],
    symbols: SymbolEntry[],
    dateOf: (path: string) => string | null
): JournalStats {
    const known = new Set(symbols.map((s) => symbolKey(s.emoji)));
    const bySymbol = new Map<string, SymbolStats>();
    for (const key of known) {
        bySymbol.set(key, { total: 0, notes: 0, days: new Map(), lastDate: null, entries: [], recent: [], undated: [] });
    }
    const journalDates = new Set<string>();
    const journalPaths = new Map<string, string>();
    const dayTotals = new Map<string, number>();
    const daySymbols = new Map<string, Set<string>>();
    const dayWords = new Map<string, number>();
    const dayDotWords = new Map<string, number>();
    const untracked = new Map<string, Untracked>();

    for (const note of notes) {
        const date = dateOf(note.path);
        if (date) {
            journalDates.add(date);
            dayWords.set(date, (dayWords.get(date) ?? 0) + (note.words ?? 0));
            dayDotWords.set(date, (dayDotWords.get(date) ?? 0) + (note.dotWords ?? 0));
            const prev = journalPaths.get(date);
            if (!prev || note.path.length < prev.length || (note.path.length === prev.length && note.path < prev)) {
                journalPaths.set(date, note.path);
            }
        }
        const seenInNote = new Set<string>();
        for (const hit of note.hits) {
            const stats = bySymbol.get(hit.token);
            if (stats) {
                stats.total++;
                if (!seenInNote.has(hit.token)) stats.notes++;
                if (date) {
                    stats.days.set(date, (stats.days.get(date) ?? 0) + 1);
                    if (!stats.lastDate || date > stats.lastDate) stats.lastDate = date;
                    dayTotals.set(date, (dayTotals.get(date) ?? 0) + 1);
                    if (!daySymbols.has(date)) daySymbols.set(date, new Set());
                    daySymbols.get(date)!.add(hit.token);
                    stats.entries.push({ date, path: note.path, line: hit.line, text: hit.text });
                } else {
                    stats.undated.push({ date: null, path: note.path, line: hit.line, text: hit.text });
                }
            } else if (isPictographic(hit.token)) {
                let u = untracked.get(hit.token);
                if (!u) {
                    u = {
                        token: hit.token,
                        display: hit.raw ?? hit.token,
                        total: 0,
                        notes: 0,
                        lastPath: note.path,
                        lastDate: date,
                    };
                    untracked.set(hit.token, u);
                }
                u.total++;
                if (!seenInNote.has(hit.token)) u.notes++;
                if (date && (!u.lastDate || date > u.lastDate)) {
                    u.lastDate = date;
                    u.lastPath = note.path;
                }
            }
            seenInNote.add(hit.token);
        }
    }

    for (const s of bySymbol.values()) {
        s.entries.sort(newestFirst);
        s.recent = s.entries.slice(0, RECENT_LIMIT);
        s.undated.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
    }

    return {
        bySymbol,
        journalDates,
        journalPaths,
        dayTotals,
        daySymbols,
        dayWords,
        dayDotWords,
        untracked: [...untracked.values()].sort((a, b) => b.total - a.total || a.token.localeCompare(b.token)),
        indexedNotes: notes.length,
    };
}

// Newest day first; within a day, in note order.
export function newestFirst(a: Mention, b: Mention): number {
    const da = a.date ?? "";
    const db = b.date ?? "";
    if (da !== db) return da < db ? 1 : -1;
    return a.path.localeCompare(b.path) || a.line - b.line;
}

// Days (distinct) a symbol was logged within the `span` days ending today.
export function daysLoggedWithin(days: Map<string, number>, today: string, span: number): number {
    const end = dayNumber(today);
    let n = 0;
    for (const d of days.keys()) {
        const k = dayNumber(d);
        if (k <= end && k > end - span) n++;
    }
    return n;
}

// Days logged in each of the last `weeks` 7-day windows ending today,
// oldest first.
export function weeklyDays(days: Map<string, number>, today: string, weeks: number): number[] {
    const end = dayNumber(today);
    const out = new Array<number>(weeks).fill(0);
    for (const d of days.keys()) {
        const ago = end - dayNumber(d);
        if (ago < 0) continue;
        const w = Math.floor(ago / 7);
        if (w < weeks) out[weeks - 1 - w]++;
    }
    return out;
}

export function streaks(days: Map<string, number>, today: string): Streaks {
    const nums = [...days.keys()].map(dayNumber).sort((a, b) => a - b);
    let longest = 0;
    let run = 0;
    for (let i = 0; i < nums.length; i++) {
        run = i > 0 && nums[i] === nums[i - 1] + 1 ? run + 1 : 1;
        longest = Math.max(longest, run);
    }
    const set = new Set(nums);
    const t = dayNumber(today);
    let cursor = set.has(t) ? t : t - 1; // today not logged yet doesn't break a streak
    let current = 0;
    while (set.has(cursor)) {
        current++;
        cursor--;
    }
    return { current, longest };
}

// The weekday a symbol clearly leans towards, if any: needs at least 5
// logged days and one weekday holding 30%+ of them.
export function weekdayLean(days: Map<string, number>): WeekdayLean | null {
    if (days.size < 5) return null;
    const counts = new Array<number>(7).fill(0);
    for (const d of days.keys()) counts[weekdayIndex(d)]++;
    const max = Math.max(...counts);
    const share = max / days.size;
    if (share < 0.3) return null;
    return { weekday: counts.indexOf(max), share };
}

export interface Change {
    key: string;
    before: number; // occurrences in the previous window
    after: number; // occurrences in the latest window
}

// Compares each symbol's occurrences in the last `span` days against the
// `span` days before that; biggest movers first.
export function compareWindows(stats: JournalStats, today: string, span = 30, limit = 5): Change[] {
    const end = dayNumber(today);
    const changes: Change[] = [];
    for (const [key, s] of stats.bySymbol) {
        let before = 0;
        let after = 0;
        for (const [d, n] of s.days) {
            const ago = end - dayNumber(d);
            if (ago < 0) continue;
            if (ago < span) after += n;
            else if (ago < span * 2) before += n;
        }
        if (before !== after) changes.push({ key, before, after });
    }
    return changes
        .sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before) || x.key.localeCompare(y.key))
        .slice(0, limit);
}

export interface Coverage {
    journalDays: number; // daily notes in the window
    daysWithSymbols: number;
    perDay: number; // average symbol occurrences per daily note
}

// How consistently daily notes carry symbols, over the `span` days ending
// today (or all time when span is omitted).
export function coverage(stats: JournalStats, today: string, span?: number): Coverage {
    const end = dayNumber(today);
    const inWindow = (d: string) => {
        const ago = end - dayNumber(d);
        return ago >= 0 && (span === undefined || ago < span);
    };
    let journalDays = 0;
    let daysWithSymbols = 0;
    let total = 0;
    for (const d of stats.journalDates) {
        if (!inWindow(d)) continue;
        journalDays++;
        const n = stats.dayTotals.get(d) ?? 0;
        if (n > 0) daysWithSymbols++;
        total += n;
    }
    return { journalDays, daysWithSymbols, perDay: journalDays ? total / journalDays : 0 };
}

// Pairs of symbols most often logged on the same day (2+ days together).
export function coOccurrences(stats: JournalStats, limit = 5): CoOccurrence[] {
    const pairs = new Map<string, CoOccurrence>();
    for (const keys of stats.daySymbols.values()) {
        const list = [...keys].sort();
        for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length; j++) {
                const id = `${list[i]}\u0000${list[j]}`;
                const p = pairs.get(id) ?? { a: list[i], b: list[j], days: 0 };
                p.days++;
                pairs.set(id, p);
            }
        }
    }
    return [...pairs.values()]
        .filter((p) => p.days >= 2)
        .sort((x, y) => y.days - x.days || x.a.localeCompare(y.a))
        .slice(0, limit);
}

// Atlas symbols not seen in the journal for `days` days (or never).
export function dormantSymbols(
    stats: JournalStats,
    symbols: SymbolEntry[],
    today: string,
    days: number
): { symbol: SymbolEntry; lastDate: string | null }[] {
    const cutoff = dayNumber(today) - days;
    return symbols
        .map((symbol) => ({ symbol, lastDate: stats.bySymbol.get(symbolKey(symbol.emoji))?.lastDate ?? null }))
        .filter(({ lastDate }) => !lastDate || dayNumber(lastDate) <= cutoff)
        .sort((a, b) => (a.lastDate ?? "").localeCompare(b.lastDate ?? "") || a.symbol.name.localeCompare(b.symbol.name));
}

// Daily counts for a heatmap: `weeks` full Monday-start weeks ending with
// the current week, oldest first, 7 days per week (future days are null).
export function heatmapWeeks(
    dayCounts: Map<string, number>,
    today: string,
    weeks: number
): ({ date: string; count: number } | null)[][] {
    const t = dayNumber(today);
    const thisMonday = t - weekdayIndex(today);
    const start = thisMonday - (weeks - 1) * 7;
    const out: ({ date: string; count: number } | null)[][] = [];
    for (let w = 0; w < weeks; w++) {
        const col: ({ date: string; count: number } | null)[] = [];
        for (let d = 0; d < 7; d++) {
            const n = start + w * 7 + d;
            if (n > t) {
                col.push(null);
                continue;
            }
            const date = dateFromDayNumber(n);
            col.push({ date, count: dayCounts.get(date) ?? 0 });
        }
        out.push(col);
    }
    return out;
}
