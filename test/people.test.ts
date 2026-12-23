import { test } from "node:test";
import assert from "node:assert/strict";
import type { PeopleNoteInput, PeopleResolver } from "../src/people.ts";
import {
    NO_SYMBOL,
    aggregatePeople,
    filterPeople,
    connectionValues,
    iconPath,
    linksIn,
    markerIndex,
    mentionsName,
    parseConnection,
    parseMarkers,
    personTypes,
} from "../src/people.ts";

test("parseConnection: plain names and links, quoted or not", () => {
    assert.deepEqual(parseConnection("Sam"), { target: null, display: "Sam" });
    assert.deepEqual(parseConnection('"[[People/Sam Whitfield|Sam]]"'), { target: "People/Sam Whitfield", display: "Sam" });
    assert.deepEqual(parseConnection("[[People/Sam Whitfield]]"), { target: "People/Sam Whitfield", display: "Sam Whitfield" });
    assert.deepEqual(parseConnection("[[Sam#Notes|S]]"), { target: "Sam", display: "S" });
    assert.equal(parseConnection("  "), null);
    assert.equal(parseConnection(42), null);
});

test("connectionValues: lists, single values and nothing", () => {
    assert.deepEqual(connectionValues(["a", 1, "b"]), ["a", "b"]);
    assert.deepEqual(connectionValues("a"), ["a"]);
    assert.deepEqual(connectionValues(null), []);
});

test("linksIn: every wiki link with its display text", () => {
    assert.deepEqual(linksIn("saw [[People/Dad|my dad]] and [[Mom]], not ![[x.png]]"), [
        { target: "People/Dad", display: "my dad" },
        { target: "Mom", display: "Mom" },
        { target: "x.png", display: "x.png" },
    ]);
});

test("mentionsName: whole words, any case", () => {
    assert.equal(mentionsName("talking with mom tonight", "Mom"), true);
    assert.equal(mentionsName("a moment", "Mom"), false);
    assert.equal(mentionsName("Liz’s mom", "Liz"), true);
    assert.equal(mentionsName("x", "J"), false);
});

test("iconPath and personTypes", () => {
    assert.equal(iconPath("Icons/{icon}_normal.png", "Breloom"), "Icons/Breloom_normal.png");
    assert.equal(iconPath("", "breloom.png"), "breloom.png");
    assert.deepEqual(personTypes(["#person/MIT", "#journal", "#person/Insta", "#Person/MIT"], "person/"), ["Insta", "MIT"]);
    assert.deepEqual(personTypes(["#person/MIT"], ""), []);
});

// A tiny vault: People/Dad, People/Mom (alias "Mother"), People/Liz, and a
// place note that paragraphs link to but which isn't a person.
const notes = new Set(["People/Dad.md", "People/Mom.md", "People/Liz.md", "Places/Boston.md"]);
const resolver: PeopleResolver = {
    resolve: (target) => {
        const name = target.split("/").pop()!.toLowerCase();
        return [...notes].find((p) => p.toLowerCase().endsWith(`/${name}.md`)) ?? null;
    },
    byName: (name) => {
        const n = name.toLowerCase();
        if (n === "mother") return "People/Mom.md";
        return [...notes].find((p) => p.startsWith("People/") && p.toLowerCase().endsWith(`/${n}.md`)) ?? null;
    },
    isPersonNote: (path) => path.startsWith("People/"),
    names: (path) => ({ name: path.split("/").pop()!.replace(/\.md$/, ""), aliases: path === "People/Mom.md" ? ["Mother"] : [] }),
};

const para = (path: string, line: number, text: string, token = "🌐") => ({ path, line, token, text });

test("aggregatePeople: property, linked paragraphs and plain names", () => {
    const inputs: PeopleNoteInput[] = [
        {
            date: "2026-10-01",
            path: "J/2026-10-01.md",
            connections: ["[[People/Dad|Dad]]", "Colin (Liz)", "mother"],
            paragraphs: [
                para("J/2026-10-01.md", 5, "saw [[People/Dad|my dad]] in [[Boston]], then [[People/Liz|Liz]]"),
                para("J/2026-10-01.md", 7, "called mom, Colin says hi"),
            ],
        },
        {
            date: "2026-10-03",
            path: "J/2026-10-03.md",
            connections: [],
            paragraphs: [para("J/2026-10-03.md", 2, "lunch with [[Dad]]", "🌐🆙")],
        },
    ];
    const { people, dayPeople, dayParagraphs } = aggregatePeople(inputs, resolver);

    const dad = people.get("note:People/Dad.md")!;
    assert.deepEqual([...dad.days.keys()], ["2026-10-01", "2026-10-03"]);
    assert.equal(dad.days.get("2026-10-01")!.listed, true);
    assert.equal(dad.days.get("2026-10-03")!.listed, false);
    assert.deepEqual(dad.days.get("2026-10-01")!.paragraphs.map((p) => p.line), [5]);
    assert.equal(dad.firstDate, "2026-10-01");
    assert.equal(dad.lastDate, "2026-10-03");

    // Linked from a paragraph only: still connected that day.
    const liz = people.get("note:People/Liz.md")!;
    assert.equal(liz.days.get("2026-10-01")!.listed, false);

    // A plain name matching an alias resolves to the note; the paragraph
    // mentioning "mom" by name attaches to her.
    const mom = people.get("note:People/Mom.md")!;
    assert.deepEqual(mom.days.get("2026-10-01")!.paragraphs.map((p) => p.line), [7]);

    // A plain name with no note; "Colin" (without "(Liz)") is found in text.
    const colin = people.get("text:colin (liz)")!;
    assert.equal(colin.path, null);
    assert.deepEqual(colin.days.get("2026-10-01")!.paragraphs.map((p) => p.line), [7]);

    // Boston is linked but isn't a person.
    assert.equal(people.has("note:Places/Boston.md"), false);
    assert.equal(people.size, 4);

    assert.deepEqual(dayPeople.get("2026-10-01"), ["note:People/Dad.md", "text:colin (liz)", "note:People/Mom.md", "note:People/Liz.md"]);
    assert.deepEqual(dayPeople.get("2026-10-03"), ["note:People/Dad.md"]);
    assert.equal(dayParagraphs.get("2026-10-01")!.length, 2);
});

test("aggregatePeople: notes listed anywhere count as people in paragraphs", () => {
    const outside = new Set([...notes, "Friends/Sam.md"]);
    const r: PeopleResolver = {
        ...resolver,
        resolve: (t) => [...outside].find((p) => p.toLowerCase().endsWith(`/${t.toLowerCase()}.md`)) ?? null,
    };
    const { people } = aggregatePeople(
        [
            { date: "2026-10-01", path: "a.md", connections: ["[[Sam]]"], paragraphs: [] },
            { date: "2026-10-02", path: "b.md", connections: [], paragraphs: [para("b.md", 0, "met [[Sam]]")] },
        ],
        r
    );
    assert.deepEqual([...people.get("note:Friends/Sam.md")!.days.keys()], ["2026-10-01", "2026-10-02"]);
});

test("parseMarkers and markerIndex", () => {
    assert.deepEqual(parseMarkers("🌐"), ["🌐"]);
    assert.deepEqual(parseMarkers(" 🌐  🍻, 🎲 🍻 "), ["🌐", "🍻", "🎲"]);
    assert.deepEqual(parseMarkers("  "), []);
    assert.equal(markerIndex("🌐🆙", ["🌐", "🍻"]), 0);
    assert.equal(markerIndex("🍻", ["🌐", "🍻"]), 1);
    assert.equal(markerIndex("🎲", ["🌐", "🍻"]), -1);
    assert.equal(markerIndex("🎲", []), -1);
    assert.equal(markerIndex("🌐🆙", ["🌐", "🌐🆙"]), 1);
});

test("aggregatePeople: extra symbols connect people, and only show when they mention someone", () => {
    const extra = (line: number, text: string) => ({ ...para("a.md", line, text, "🍻"), needsPerson: true });
    const { people, dayParagraphs } = aggregatePeople(
        [
            {
                date: "2026-10-01",
                path: "a.md",
                connections: ["[[Mom]]"],
                paragraphs: [
                    para("a.md", 0, "quiet day"),
                    extra(1, "hung out at home"),
                    extra(2, "bowling with [[Dad]]"),
                    extra(3, "tea with mom"),
                ],
            },
            { date: "2026-10-02", path: "b.md", connections: [], paragraphs: [extra(0, "arcade in [[Boston]]")] },
        ],
        resolver
    );
    const dad = people.get("note:People/Dad.md")!.days.get("2026-10-01")!;
    assert.equal(dad.listed, false);
    assert.deepEqual(dad.paragraphs.map((p) => p.line), [2]);
    assert.deepEqual(people.get("note:People/Mom.md")!.days.get("2026-10-01")!.paragraphs.map((p) => p.line), [3]);
    assert.deepEqual(dayParagraphs.get("2026-10-01")!.map((p) => p.line), [0, 2, 3]);
    assert.equal(dayParagraphs.has("2026-10-02"), false);
});

test("filterPeople: by symbol, or days with nothing written", () => {
    const p = (path: string, line: number, text: string, marker: string) => ({ ...para(path, line, text, marker), marker });
    const stats = aggregatePeople(
        [
            {
                date: "2026-10-01",
                path: "a.md",
                connections: ["[[Dad]]", "[[Mom]]"],
                paragraphs: [p("a.md", 0, "called [[Dad]]", "🌐"), p("a.md", 1, "bowling with [[Dad]]", "🍻")],
            },
            { date: "2026-10-02", path: "b.md", connections: ["[[Dad]]"], paragraphs: [p("b.md", 0, "quiet day", "🌐")] },
            { date: "2026-10-03", path: "c.md", connections: [], paragraphs: [p("c.md", 0, "arcade with [[Liz]]", "🍻")] },
        ],
        resolver
    );
    const [dad, mom, liz] = ["Dad", "Mom", "Liz"].map((n) => `note:People/${n}.md`);
    assert.equal(filterPeople(stats, ""), stats);

    const beer = filterPeople(stats, "🍻");
    assert.deepEqual([...beer.people.keys()].sort(), [dad, liz].sort());
    assert.deepEqual(beer.people.get(dad)!.days.get("2026-10-01")!.paragraphs.map((x) => x.line), [1]);
    assert.equal(beer.people.get(dad)!.lastDate, "2026-10-01");
    assert.deepEqual([...beer.dayPeople], [["2026-10-01", [dad]], ["2026-10-03", [liz]]]);

    // The main symbol keeps its entries that mention no one.
    const globe = filterPeople(stats, "🌐");
    assert.deepEqual([...globe.dayPeople], [["2026-10-01", [dad]], ["2026-10-02", []]]);

    const none = filterPeople(stats, NO_SYMBOL);
    assert.deepEqual([...none.dayPeople], [["2026-10-01", [mom]], ["2026-10-02", [dad]]]);
    assert.equal(none.dayParagraphs.size, 0);

    // The original is untouched.
    assert.equal(stats.people.get(dad)!.days.size, 2);
});
