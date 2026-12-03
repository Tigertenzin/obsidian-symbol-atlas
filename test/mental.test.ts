import { test } from "node:test";
import assert from "node:assert/strict";
import {
    DEFAULT_MOOD_VALUES,
    aggregateMental,
    formatPoints,
    monthlyAverages,
    moodIconPath,
    moodValues,
    recentVibe,
    weekdayAverages,
    withinDays,
} from "../src/mental.ts";

const note = (date: string, ...moods: string[]) => ({ date, path: `J/${date}.md`, moods });

test("moodValues: lists, single values, links and junk", () => {
    assert.deepEqual(moodValues(["Happy", " Sigh ", 3, null, ""]), ["Happy", "Sigh", "3"]);
    assert.deepEqual(moodValues("Joyous"), ["Joyous"]);
    assert.deepEqual(moodValues(["[[Moods/Happy|Happy]]", "[[Sad]]"]), ["Happy", "Sad"]);
    assert.deepEqual(moodValues(undefined), []);
    assert.deepEqual(moodValues({ a: 1 }), []);
});

test("aggregateMental: baseline plus points, split into positive and negative", () => {
    const stats = aggregateMental(
        [note("2026-12-02", "Happy", "Joyous"), note("2026-12-01", "happy", "Sigh", "Pain"), note("2026-11-30"), note("2026-11-29", "Weird")],
        DEFAULT_MOOD_VALUES,
        5
    );
    assert.deepEqual(
        stats.days.map((d) => [d.date, d.score, d.positive, d.negative]),
        [
            ["2026-11-29", 5, 0, 0],
            ["2026-11-30", 5, 0, 0],
            ["2026-12-01", 3, 1, -3],
            ["2026-12-02", 8, 3, 0],
        ]
    );
    // Case-insensitive, counted under the configured name.
    assert.equal(stats.counts.get("Happy"), 2);
    assert.deepEqual([...stats.unlisted], [["Weird", 1]]);
    assert.equal(stats.counts.get("Weird"), 1);
});

test("withinDays and recentVibe: today included, days with no mood left out of the vibe", () => {
    const { days } = aggregateMental(
        [note("2026-11-26", "Crying"), note("2026-11-27", "Joyous"), note("2026-12-02"), note("2026-12-03", "Sad")],
        DEFAULT_MOOD_VALUES,
        5
    );
    assert.deepEqual(withinDays(days, "2026-12-03", 7).map((d) => d.date), ["2026-11-27", "2026-12-02", "2026-12-03"]);
    assert.equal(withinDays(days, "2026-12-03", 0).length, 4);
    assert.equal(recentVibe(days, "2026-12-03"), (7 + 4) / 2);
    assert.equal(recentVibe(days, "2027-01-30"), null);
});

test("monthly and weekday averages skip days with no mood", () => {
    const { days } = aggregateMental(
        [note("2026-11-30", "Joyous"), note("2026-12-01", "Sad"), note("2026-12-02"), note("2026-12-07", "Happy")],
        DEFAULT_MOOD_VALUES,
        5
    );
    assert.deepEqual(monthlyAverages(days), [
        { key: "2026-11", average: 7, days: 1 },
        { key: "2026-12", average: 5, days: 2 },
    ]);
    const wd = weekdayAverages(days);
    assert.deepEqual(wd[0], { key: "0", average: 6.5, days: 2 }); // Mondays: Nov 30, Dec 7
    assert.deepEqual(wd[1], { key: "1", average: 4, days: 1 });
    assert.equal(wd[2].days, 0);
});

test("moodIconPath and formatPoints", () => {
    assert.equal(moodIconPath("/Icons/lilligant_{mood}.png", "Teary-Eyed"), "Icons/lilligant_Teary-Eyed.png");
    assert.equal(formatPoints(2), "+2");
    assert.equal(formatPoints(-1), "−1");
    assert.equal(formatPoints(0), "0");
});
