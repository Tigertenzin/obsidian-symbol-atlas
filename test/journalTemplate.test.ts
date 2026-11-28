import { test } from "node:test";
import assert from "node:assert/strict";
import { fillTemplate } from "../src/journalTemplate.ts";

// A tiny stand-in for moment: understands YYYY-MM-DD and "dddd", and day offsets.
const ctx = {
    title: "Journal 2026-11-28 Sat",
    date: "2026-11-28",
    formatDate: (date: string, format: string, offset?: { amount: number; unit: string }) => {
        const t = new Date(`${date}T00:00:00Z`);
        if (offset?.unit === "d") t.setUTCDate(t.getUTCDate() + offset.amount);
        if (format === "dddd") return t.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
        return `${format}|${t.toISOString().slice(0, 10)}`;
    },
    formatNow: (format: string) => `now(${format})`,
};

test("fillTemplate: Daily notes variables", () => {
    assert.equal(fillTemplate("# {{title}}", ctx), "# Journal 2026-11-28 Sat");
    assert.equal(fillTemplate("{{date}} / {{ DATE }}", ctx), "Journal 2026-11-28 Sat / Journal 2026-11-28 Sat");
    assert.equal(fillTemplate("{{time}} {{time:h a}}", ctx), "now(HH:mm) now(h a)");
    assert.equal(fillTemplate("{{date:dddd}}", ctx), "Saturday");
    assert.equal(fillTemplate("{{date+1d:YYYY-MM-DD}}", ctx), "YYYY-MM-DD|2026-11-29");
    assert.equal(fillTemplate("{{yesterday}} {{tomorrow}}", ctx), "YYYY-MM-DD|2026-11-27 YYYY-MM-DD|2026-11-29");
});

test("fillTemplate: leaves other syntax alone", () => {
    const t = "<% tp.date.now() %> {{unknown}} ```dataviewjs\nawait dv.view('x')\n```";
    assert.equal(fillTemplate(t, ctx), t);
});
