// Fills a journal template the way Obsidian's Daily notes (and the Calendar
// plugin) do, so existing daily-note templates keep working:
//   {{title}}, {{date}}       the new note's name
//   {{time}}                  the current time, HH:mm
//   {{date:FORMAT}}           the note's date in a moment.js format
//   {{date+1d:FORMAT}}        ...shifted (units: d, w, M, y; also -)
//   {{time:FORMAT}}           the current time in a moment.js format
//   {{yesterday}}, {{tomorrow}}  YYYY-MM-DD
// Anything else, including Templater's <% %>, is left untouched for other
// plugins to process. Pure: formatting is passed in (moment at runtime).

export type DateFormatter = (
    date: string, // YYYY-MM-DD
    format: string,
    offset?: { amount: number; unit: "d" | "w" | "M" | "y" }
) => string;

export interface TemplateContext {
    title: string; // the note's name, without .md
    date: string; // YYYY-MM-DD
    formatDate: DateFormatter;
    formatNow: (format: string) => string;
}

const VARIABLE = /{{\s*(date|time|title|yesterday|tomorrow)\s*(?:([+-]\d+)\s*([dwMy]))?\s*(?::(.*?))?\s*}}/gi;

export function fillTemplate(template: string, ctx: TemplateContext): string {
    return template.replace(VARIABLE, (match, name: string, amount?: string, unit?: string, format?: string) => {
        const fmt = format?.trim();
        switch (name.toLowerCase()) {
            case "title":
                return ctx.title;
            case "yesterday":
                return ctx.formatDate(ctx.date, "YYYY-MM-DD", { amount: -1, unit: "d" });
            case "tomorrow":
                return ctx.formatDate(ctx.date, "YYYY-MM-DD", { amount: 1, unit: "d" });
            case "time":
                return ctx.formatNow(fmt || "HH:mm");
            case "date": {
                const offset = amount && unit ? { amount: Number(amount), unit: unit as "d" | "w" | "M" | "y" } : undefined;
                if (!fmt && !offset) return ctx.title;
                return ctx.formatDate(ctx.date, fmt || "YYYY-MM-DD", offset);
            }
        }
        return match;
    });
}
