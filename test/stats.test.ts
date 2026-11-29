import { test } from "node:test";
import assert from "node:assert/strict";
import {
    aggregate,
    coOccurrences,
    compareWindows,
    compileDateFormat,
    calendarWordCount,
    countWords,
    coverage,
    dormantSymbols,
    extractTokens,
    formatJournalDate,
    heatmapWeeks,
    journalDater,
    streaks,
    weekdayIndex,
    weekdayLean,
    weeklyDays,
} from "../src/stats.ts";

test("compileDateFormat: the user's 'Journal 2026-10-05 Mon' style", () => {
    const parse = compileDateFormat("[Journal] YYYY-MM-DD ddd")!;
    assert.equal(parse("Journal 2026-10-05 Mon"), "2026-10-05");
    assert.equal(parse("journal 2026-10-05 mon"), "2026-10-05");
    assert.equal(parse("Journal 2026-10-05"), null);
    assert.equal(parse("Journal 2026-02-30 Mon"), null);
    assert.equal(parse("Meeting notes"), null);
});

test("compileDateFormat: other common formats", () => {
    assert.equal(compileDateFormat("YYYY-MM-DD")!("2026-01-09"), "2026-01-09");
    assert.equal(compileDateFormat("dddd, MMMM Do YYYY")!("Monday, October 5th 2026"), "2026-10-05");
    assert.equal(compileDateFormat("DD.MM.YY")!("05.10.26"), "2026-10-05");
    assert.equal(compileDateFormat("D MMM YYYY")!("5 Oct 2026"), "2026-10-05");
    assert.equal(compileDateFormat("journal"), null); // no date tokens
    assert.equal(compileDateFormat(""), null);
});

test("journalDater: folder scoping and nested formats", () => {
    const dateOf = journalDater("05 - Journal", "[Journal] YYYY-MM-DD ddd");
    assert.equal(dateOf("05 - Journal/2026/Journal 2026-10-05 Mon.md"), "2026-10-05");
    assert.equal(dateOf("Other/Journal 2026-10-05 Mon.md"), null);
    assert.equal(dateOf("05 - Journal/Symbol Atlas.md"), null);
    const nested = journalDater("Daily", "YYYY/MM/YYYY-MM-DD");
    assert.equal(nested("Daily/2026/10/2026-10-05.md"), "2026-10-05");
    assert.equal(journalDater("", "YYYY-MM-DD")("2026-10-05.md"), "2026-10-05");
});

test("extractTokens: whole symbol before the suffix, entry text, skips word fields", () => {
    const hits = extractTokens(
        "- 🧭:: tired but okay\n- 🧠📺:: a doc\n- mood:: fine\n**⭐️**:: bold\n🎮:: one 🛍️:: two",
        "::"
    );
    assert.deepEqual(
        hits.map((h) => [h.token, h.line, h.text]),
        [
            ["🧭", 0, "tired but okay"],
            ["🧠📺", 1, "a doc"],
            ["⭐", 3, "bold"],
            ["🎮", 4, "one"],
            ["🛍️".replace(/️/g, ""), 4, "two"],
        ]
    );
});

test("extractTokens: no suffix counts emoji runs", () => {
    const hits = extractTokens("Played 🎮 then 🧠📺 later", "");
    assert.deepEqual(hits.map((h) => h.token), ["🎮", "🧠📺"]);
});

const sym = (emoji: string, name = emoji) => ({ id: emoji, emoji, name });

test("aggregate + per-symbol stats", () => {
    const dateOf = journalDater("J", "YYYY-MM-DD");
    const notes = [
        { path: "J/2026-10-01.md", hits: extractTokens("🧭:: meh\n🎮:: game", "::") },
        { path: "J/2026-10-02.md", hits: extractTokens("🧭:: good\n🎮:: again\n🌧️:: rain", "::") },
        { path: "J/2026-10-04.md", hits: extractTokens("🧭:: great", "::") },
        { path: "J/2026-10-05.md", hits: extractTokens("nothing logged", "::") },
        { path: "Notes/idea.md", hits: extractTokens("🎮:: not a journal note", "::") },
    ];
    const symbols = [sym("🧭"), sym("🎮"), sym("📚")];
    const stats = aggregate(notes, symbols, dateOf);
    const mood = stats.bySymbol.get("🧭")!;
    assert.equal(mood.total, 3);
    assert.equal(mood.lastDate, "2026-10-04");
    assert.deepEqual(mood.recent.map((e) => e.text), ["great", "good", "meh"]);
    assert.equal(stats.bySymbol.get("🎮")!.total, 3);
    assert.equal(stats.bySymbol.get("🎮")!.days.size, 2);
    assert.deepEqual(stats.untracked.map((u) => [u.token, u.display, u.total, u.lastDate]), [["🌧", "🌧️", 1, "2026-10-02"]]);

    assert.equal(daysLogged(mood.days), 3);
    assert.deepEqual(streaks(mood.days, "2026-10-05"), { current: 1, longest: 2 });
    assert.deepEqual(streaks(mood.days, "2026-10-04"), { current: 1, longest: 2 });
    assert.deepEqual(weeklyDays(mood.days, "2026-10-05", 2), [0, 3]);

    const cov = coverage(stats, "2026-10-05");
    assert.equal(cov.journalDays, 4);
    assert.equal(cov.daysWithSymbols, 3);
    assert.deepEqual(coOccurrences(stats).map((p) => p.days), [2]);
    assert.deepEqual(
        dormantSymbols(stats, symbols, "2026-10-05", 60).map((d) => d.symbol.emoji),
        ["📚"]
    );
    assert.deepEqual(compareWindows(stats, "2026-11-02", 30).map((c) => [c.key, c.before, c.after]), [
        ["🎮", 2, 0],
        ["🧭", 2, 1],
    ]);
});

function daysLogged(days: Map<string, number>) {
    return days.size;
}

test("weekdays and heatmap layout", () => {
    assert.equal(weekdayIndex("2026-10-05"), 0); // a Monday
    assert.equal(weekdayIndex("2026-10-11"), 6);
    const saturdays = new Map(["2026-09-05", "2026-09-12", "2026-09-19", "2026-09-26", "2026-09-29"].map((d) => [d, 1]));
    assert.deepEqual(weekdayLean(saturdays), { weekday: 5, share: 0.8 });
    const grid = heatmapWeeks(new Map([["2026-10-05", 2]]), "2026-10-06", 2);
    assert.equal(grid.length, 2);
    assert.deepEqual(grid[1][0], { date: "2026-10-05", count: 2 });
    assert.equal(grid[1][2], null); // Wednesday is in the future
});

test("extractTokens: entry text runs on over plain continuation lines", () => {
    const note = [
        "- 🧭:: tired but okay",
        "  slept badly, [[Coffee]] helped",
        "- ⭐:: shipped it",
        "mood:: fine",
        "🎮:: played",
        "",
        "not part of it",
        "🛍️:: bought a lamp",
        "## Next heading",
        "🎮:: one 🧭:: two",
        "and more",
    ].join("\n");
    assert.deepEqual(
        extractTokens(note, "::").map((h) => [h.token, h.line, h.text]),
        [
            ["🧭", 0, "tired but okay\nslept badly, [[Coffee]] helped"],
            ["⭐", 2, "shipped it"],
            ["🎮", 4, "played"],
            ["🛍", 7, "bought a lamp"],
            ["🎮", 9, "one"],
            ["🧭", 9, "two\nand more"],
        ]
    );
    // Without a suffix, every emoji run counts and nothing runs on.
    assert.equal(extractTokens("🧭 tired\nmore", "")[0].text, "tired");
});

test("aggregate: keeps every journal entry, plus entries in other notes", () => {
    const symbols = [{ id: "a", emoji: "🧭", name: "Feeling" }];
    const dateOf = journalDater("", "YYYY-MM-DD");
    const notes = [];
    for (let d = 1; d <= 12; d++) {
        const date = `2026-10-${String(d).padStart(2, "0")}`;
        notes.push({ path: `${date}.md`, hits: [{ token: "🧭", line: 0, text: `day ${d}` }] });
    }
    notes.push({ path: "Ideas.md", hits: [{ token: "🧭", line: 3, text: "undated" }] });
    const st = aggregate(notes, symbols, dateOf).bySymbol.get("🧭")!;
    assert.equal(st.entries.length, 12);
    assert.equal(st.entries[0].date, "2026-10-12");
    assert.equal(st.entries[11].date, "2026-10-01");
    assert.equal(st.recent.length, 10);
    assert.deepEqual(st.undated, [{ date: null, path: "Ideas.md", line: 3, text: "undated" }]);
    assert.equal(st.total, 13);
});

test("formatJournalDate: round-trips through compileDateFormat", () => {
    const formats = [
        "YYYY-MM-DD",
        "[Journal] YYYY-MM-DD ddd",
        "Journal YYYY-MM-DD ddd",
        "dddd, MMMM Do YYYY",
        "DD.MM.YY",
        "D MMM YYYY",
        "YYYY/MM/YYYY-MM-DD",
    ];
    const dates = ["2026-10-05", "2026-01-01", "2026-11-11", "2026-03-22", "2024-02-29", "2026-12-31"];
    for (const f of formats) {
        const parse = compileDateFormat(f)!;
        for (const d of dates) assert.equal(parse(formatJournalDate(f, d)), d, `${f} ${d}`);
    }
    assert.equal(formatJournalDate("[Journal] YYYY-MM-DD ddd", "2026-11-28"), "Journal 2026-11-28 Sat");
    assert.equal(formatJournalDate("dddd, MMMM Do YYYY", "2026-10-22"), "Thursday, October 22nd 2026");
    assert.equal(formatJournalDate("Do", "2026-10-11"), "11th");
});

test("aggregate: journalPaths maps each date to its note", () => {
    const dateOf = journalDater("J", "YYYY-MM-DD");
    const stats = aggregate(
        [
            { path: "J/old/2026-10-05.md", hits: [] },
            { path: "J/2026-10-05.md", hits: [] },
            { path: "J/2026-10-06.md", hits: [] },
            { path: "Other.md", hits: [] },
        ],
        [],
        dateOf
    );
    assert.deepEqual([...stats.journalPaths], [
        ["2026-10-05", "J/2026-10-05.md"],
        ["2026-10-06", "J/2026-10-06.md"],
    ]);
});

test("countWords: counts prose, skipping frontmatter, code and comments", () => {
    assert.equal(countWords(""), 0);
    assert.equal(countWords("Went for a long walk, didn't rain."), 7);
    assert.equal(countWords("---\ntags: [journal, daily]\nmood: ok\n---\nOne two three"), 3);
    assert.equal(countWords("Before\n```dataviewjs\nconst a = dv.pages();\n```\nAfter"), 2);
    assert.equal(countWords("Kept %%hidden note%% and <!-- also hidden --> words"), 3);
    assert.equal(countWords("See [[Some Note|the note]] and [a link](https://example.com/x)"), 6);
    assert.equal(countWords("🧭:: feeling well-rested — 7.5 hours, up at 6:30"), 8);
    assert.equal(countWords("日记 today"), 3);
});

test("aggregate: dayWords sums words per journal date", () => {
    const dateOf = journalDater("J", "YYYY-MM-DD");
    const stats = aggregate(
        [
            { path: "J/2026-10-05.md", hits: [], words: 120 },
            { path: "J/old/2026-10-05.md", hits: [], words: 30 },
            { path: "J/2026-10-06.md", hits: [] },
            { path: "Other.md", hits: [], words: 500 },
        ],
        [],
        dateOf
    );
    assert.deepEqual([...stats.dayWords], [
        ["2026-10-05", 150],
        ["2026-10-06", 0],
    ]);
});

test("calendarWordCount: the Calendar plugin's count, frontmatter and dashes included", () => {
    assert.equal(calendarWordCount(""), 0);
    // "---", "a", "b", "---", "-", "hello", "world", "7.5"
    assert.equal(calendarWordCount("---\na: b\n---\n- 🧭:: hello world 7.5"), 8);
    assert.equal(calendarWordCount("café naïve x-ray 1,000"), 4);
    assert.equal(calendarWordCount("1x2 a.b"), 3); // "1x2", "a", "b"
    // The plugin's quirk: Han characters aren't counted.
    assert.equal(calendarWordCount("日本語"), 0);
});
