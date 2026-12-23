# Daily Journal Atlas — Obsidian Plugin

A journal system for Obsidian, built around how I journal: log your days
with your own symbols (from your "Symbol Atlas", a list of {emoji,
descriptor} pairs), then look back on them with a calendar, stats, a symbol
explorer, and pages for the people you saw and your state of mind.

*Formerly Symbol Atlas.* It started as just the symbol picker and grew into
a whole journal system, so it got a new name in 1.8.0. Its plugin ID is
still `symbol-atlas`, so your settings, plugin folder and hotkeys carry over
unchanged.

## Motivation

I created this plugin as a way to make adding emoji into my daily journal more convenient. Why? 

I try and journal every day, it’s very helpful for me to reflect and remember my days, how i’m feeling, what i do, etc. I took from [this obsidian set-up on discord] the idea of using emoji to represent certain types of things happening during the day. examples include: 
- 🧭:: how i’m feeling, generally 
- ⭐:: something i accomplished and am proud of 
- 🛍️:: extraneously spending money 
- 🎮:: playing a video game 

i found the process of doing this, at base, kinda annoying on multiple fronts. for one, having to search amongst the entire set of emoji can be difficult, especially if it’s a symbol you don’t often use, so you forget the exact name or string to search for it. and it can be easy to forget certain symbols even exist without reference a note used to record all the symbols you use (in my case, a “Symbol Atlas”). 

that’s why i had the idea for this plugin. it essentially just presents a list of all the symbols on your Symbol Atlas, along with a description of what each symbol means to you. you can search based on either the emoji name *or* the meaning of that symbol, and quickly insert it. 

There’s also the option to append a predefined string after the symbol, in my case: `::`. this is useful for later querying these symbols using things like dataviewjs, to make tables or charts that include such emoji information. totally optional and user configurable. 

## Features

- **Symbol picker**
  - Open it from the command palette or with a hotkey (default:
    Cmd/Ctrl+Shift+E; change it in Settings → Hotkeys).
  - Fuzzy search by descriptor, subtitle, or the emoji's own name (typing
    "brain" finds 🧠, even inside combos like 🧠📺).
  - Sort by recently used or alphabetically.
  - Inserts the symbol at your cursor, optionally followed by text of your
    choice (e.g. `::`).
- **Your Symbol Atlas**
  - Manage symbols in settings: add, edit, and delete them, each with an
    optional subtitle for extra context.
  - Or keep them in a note: list items like `- 🧭:: how i'm feeling` under a
    heading you choose become symbols.
    - Sub-bullets under a symbol become its subtitle.
    - The list re-syncs whenever you save the note.
  - Import and export the list as JSON.
- **Your journal**, independent of the Daily notes plugin
  - "Open today's journal entry" creates or opens today's entry, with your
    own folder, filename format and template. Daily notes stays free for
    other notes.
  - Step to the previous or next entry with commands.
  - A month calendar in the sidebar: click a day to open (or create) its
    entry; dots show how many symbols you logged, or how much you wrote.
- **Mental** (optional): your state of mind
  - Each journal entry's moods (e.g. `stateOfMind: [Happy, Sigh]`) add
    their points to a baseline of 5 for the day's score.
  - A graph of the score over 30 days to all time, the "general vibe"
    (last 7 days), how often you log each mood, and averages by month and
    weekday.
- **People** (optional): who you connected with, and what you wrote
  - A page of everyone from your journal, with their icons, like the symbol
    explorer: pick someone to see every day with them and the paragraphs
    you wrote about them.
  - People come from a frontmatter list (e.g. `PersonalConnections`) and
    from links in "people" paragraphs (entries logged with symbols you
    choose, e.g. 🌐).
  - Filter by people notes, plain names, or type (from tags like
    `person/family`). The calendar's hover lists who you saw that day.
- **Sidebar** for quick inserting
  - A few totals at a glance, plus the symbols you've logged in today's note.
  - Your symbols as a list or a grid of emoji buttons. Tap one to insert it
    into the note you were editing, or copy it.
  - Filter, sort, and hide descriptions.
- **Stats page** for your journal
  - Activity heatmap, for all symbols or just one.
  - 30-day trend, coverage (how many daily notes have symbols), and symbols
    often logged together.
  - A card per symbol: times logged, last logged, frequency, streaks,
    weekday pattern, and recent entries linking to their notes.
  - Upkeep: symbols you use but haven't added to your atlas (one tap to add
    them), and symbols you haven't logged in a while.
  - Dates come from your daily notes' file names, in whatever format you use
    (e.g. `Journal 2026-10-05 Mon`).
  - Every stat can be switched on or off in settings.
- **Symbol explorer** for browsing your entries
  - A grid of your symbols with entry counts: search, sort, and filter to
    used or unused symbols.
  - Pick one to see every entry for it, grouped by day and rendered like
    the note itself (links, bold, etc.), or browse every symbol's entries
    at once.
  - Search inside entries ("every 🧭 entry mentioning *tired*").
  - Jump to any entry in its note.
- **Works on desktop, iPhone, and iPad.**

## Installing and updating

Download `main.js`, `manifest.json`, and `styles.css` from the
[latest release](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/latest) into your vault's
`.obsidian/plugins/symbol-atlas/` folder (create it if needed), then enable
or reload Daily Journal Atlas in Settings → Community plugins. To update, replace
the same three files and restart Obsidian. Requires Obsidian 1.6.6 or newer.

## How data is stored

Symbols live inside Obsidian's own plugin data file:
`<vault>/.obsidian/plugins/symbol-atlas/data.json`
This is created automatically the first time you save a setting or add a
symbol. You can also copy/paste your list as JSON via the Import/Export
buttons in settings, e.g. to back it up or edit it in bulk.


## Customizing your Symbol Atlas

Go to Settings > Daily Journal Atlas. The settings are split into tabs:
**Symbols**, **Sidebar & calendar**, **Journal**, **Stats page**, **People**
and **Mental**. On the Symbols tab you can:
- Add a new emoji + descriptor pair, with an optional subtitle.
- Edit or delete existing entries.
- Switch sort mode between "Recently used" and "Alphabetical".
- Set text to automatically insert after each symbol (e.g. `::`).
- Export your list as JSON, or paste in a JSON array to bulk-import.

### Sourcing symbols from a note instead

By default symbols are managed directly in the Symbols tab of the settings. If you'd
rather maintain them as a list in a note you already keep (e.g. a "symbol
legend" note), switch **Symbol source** to "Vault note" and configure:
- **Source note** — start typing to search your vault, then pick a note.
- **Heading** — pick a level-2 (`##`) heading in that note. Every list item
  under it, at any nesting depth, of the form `- <emoji>:: <descriptor>`
  becomes a symbol. A sub-bullet directly under a symbol that does NOT
  itself contain `::` becomes that symbol's subtitle (shown under its name
  in the picker) — handy for a symbol that needs more explanation than the
  descriptor alone gives. Multiple such sub-bullets join into one subtitle.
  Any other list item without `::` is otherwise ignored, so you can freely
  mix in plain notes/comments. The section ends at the next `#`/`##`
  heading, so other sections in the same note are left alone.

The plugin re-syncs automatically whenever the note is saved, and there's
also a manual "Sync now" button. While in this mode, symbols are read-only
from the settings tab (edit the note instead); switching back to "Manual
list" leaves your most-recently-synced symbols in place as an editable
starting point.


## Sidebar, stats page, and explorer

**The sidebar** (map icon in the ribbon, or "Open sidebar") is
for quick inserting. At the top it shows a few totals and what you've logged
in today's daily note, plus an **Open stats** button. Below that are your
symbols, as a list (with an optional one-line summary like "34× · last 3d
ago") or a grid of emoji buttons. Tap one to insert it at the cursor of the
last note you were editing; on a phone the sidebar closes afterwards. The
buttons next to the filter switch list/grid and hide/show descriptions for
the moment; their defaults are in settings.

**The stats page** opens as a tab ("Open stats" in the sidebar, or the "Open
symbol stats" command) and has room for the details:
- **Overview**: symbols, entries in your notes, journal days, insertions,
  and your most logged / most inserted symbols.
- **Activity heatmap**: entries per day over the last year (half a year on
  narrow screens), for all symbols or one.
- **30-day trend**: the biggest changes between the last 30 days and the
  30 before.
- **Coverage**: how many daily notes have symbols, and how many per day.
- **Often logged together**: symbols that show up on the same days.
- **Upkeep**: *untracked symbols* (logged in notes but missing from your
  atlas, with a + to add them) and *dormant symbols* (not logged in 60+
  days, configurable).
- **A card per symbol**: count in vault, last logged, days logged in the
  last 30 with weekly bars, current and best streak, insert count, weekday
  pattern, and recent entries linking to their notes.

Every section can be switched on or off in settings.

**The symbol explorer** opens as a tab too ("Explore" in the sidebar, the
telescope icon on a stats card, or the "Open Symbol explorer" command):
- **Symbols** on one side: cards with each symbol's entry count and when it
  was last logged (or icons only), with search, sort (most entries,
  recently logged, A–Z, atlas order) and a used/unused filter.
- **Entries** on the other: every entry for the selected symbol, or for all
  symbols, newest day first. An entry is the text after the symbol plus any
  plain lines that continue it, rendered as markdown. Click a date to open
  that day's note, or the arrow to jump to the entry's line.
- **Search entries** to narrow the list to text you remember; matches are
  highlighted.
- **Other notes**: tick it to include entries outside your daily notes.
On wide panes the two sit side by side; on a phone the entries show below
the symbols.

**Set up your journal first.** Date-based stats come from your daily notes,
so in Settings → Daily Journal Atlas → Journal, set:
- **Daily notes folder**: e.g. `05 - Journal` (subfolders included; blank
  means the whole vault).
- **Daily note filename format**: the same syntax as the Daily Notes
  plugin. `YYYY` year, `MM`/`MMM` month, `DD`/`Do` day, `ddd` weekday, and
  other words in `[brackets]`. For notes named `Journal 2026-10-05 Mon`, use
  `[Journal] YYYY-MM-DD ddd`. The setting shows how many notes match.
  If the Daily Notes core plugin is on, you can copy its settings in one click.

**Creating entries.** Daily Journal Atlas can also create and open your journal
entries itself, with its own settings, so the Daily notes core plugin (or
Periodic Notes) is free to manage a different daily note. In Settings →
Daily Journal Atlas → Journal → New entries:
- **New entry folder**: where new entries go, e.g. `05 - Journal/Entries`
  (blank means the daily notes folder). It should be inside the daily notes
  folder so new entries count; the setting shows where today's entry would
  be and warns if it wouldn't.
- **Template**: a note copied into each new entry. It supports the same
  variables as Daily notes: `{{date}}`, `{{title}}`, `{{time}}`,
  `{{date:FORMAT}}` (moment.js formats, with offsets like
  `{{date+1d:YYYY-MM-DD}}`), `{{yesterday}}` and `{{tomorrow}}`. Leave it
  blank to create an empty note, which lets other plugins fill it in; for
  example, a Templater folder template on that folder keeps working.
  Templater commands (`<% %>`) inside the template are left for Templater.
- **Confirm before creating**: ask before creating an entry from the
  calendar.

Commands: "Open today's journal entry", "Open previous journal entry" and
"Open next journal entry" (the last two while a journal entry is open).

**The calendar** sits at the top of the sidebar (turn it off with Settings →
Daily Journal Atlas → Sidebar & calendar → Show calendar, where you can also pick
the day the week starts on). The dots under each day show either how many
different symbols you logged, or how much you wrote: choose with **Calendar
dots show**, and set **Words per dot** (one dot per that many words, up to
five). Word counts leave out frontmatter, code blocks, comments and the
symbols themselves. Click a day to open its entry, creating it if
needed; Ctrl/Cmd-click opens it in a new tab, and hovering with Ctrl/Cmd
shows a preview. A hollow dot is an entry with nothing to count, and
hovering a day lists its symbols and word count. The entry you're
viewing is highlighted.

An entry is a symbol followed by your suffix (e.g. `🧭:: tired but okay`).
The plugin keeps a small index of entries (`symbol-index.json` in the
plugin folder) and updates it as you edit, so stats stay current without
re-reading every note.

## People

Turn it on in Settings → Daily Journal Atlas → People, then open it from the
sidebar's **People** button or the "Open people" command. Turning it off
hides the page, button and command, and keeps your settings.

- **People property**: the frontmatter list of who you connected with
  that day, e.g. `PersonalConnections`. Items can be plain names (`Sam`) or
  links to people notes (`[[People/Sam Whitfield|Sam]]`).
- **People folder**: where your people notes are. Plain names match notes
  here by name or alias, and links to these notes in people paragraphs
  count too. Notes linked from the property always count as people.
- **People paragraph symbols**: entries logged with these symbols (default
  🌐), or a symbol starting with one like 🌐🆙, are where you write about
  people. Separate several with spaces, e.g. `🌐 🍻`. Anyone linked in one
  counts as connected that day, even if they're not in the property. Put
  your main people symbol first: entries from the others only show when
  they mention someone.
- **Icon property** and **Icon image**: the people note property naming
  their icon (e.g. `pmd_Icon: Breloom`), and where the image is, with
  `{icon}` for the value, e.g.
  `09 - Utilities/obsidian stuff/friend icons/{icon}_normal.png`. Leave
  the image blank if the property holds the image's name or a link to it.
  People without an icon show their initial.
- **Type tag prefix**: tags like `person/family` become types to filter by.

Below the settings, a summary shows how many people were found and lists
icon images that couldn't be found.

On the page, each person shows how many days you connected. Pick someone to
see those days, newest first, with the people paragraphs that mention them:
by link, or by name when they're in that day's property ("called mom" for a
listed `[[Mom]]`). With no one picked, each day lists who you were with and
all its people paragraphs. Search looks through what you wrote.

The buttons at the top filter the whole page by symbol: pick one of your
people symbols to see only the people and days logged with it, or **No
symbol** for days someone is in the property but you didn't write about them.
Day counts follow the filter, so you can see who you hang out with most.

## Mental

A page for your state of mind, from a frontmatter list of moods on each
journal entry (e.g. `stateOfMind: [Happy, Sigh]`). Every mood is worth some
points; a day's score is the baseline (5) plus its moods' points, so a day
with Happy (+1) and Sigh (−1) scores 5, and Joyous (+2) alone scores 7.

Turn it on in Settings → Daily Journal Atlas → Mental, then open it from the
sidebar's **Mental** button or the "Open mental" command.

- **Mood property**: the frontmatter list, e.g. `stateOfMind`.
- **Baseline**: a day's score before its moods (default 5). Days with no
  moods score this.
- **Mood image**: where each mood's picture is, with `{mood}` for its name,
  e.g. `09 - Utilities/obsidian stuff/icons/lilligant_{mood}.png`. Without
  one, moods show their first letter.
- **Moods**: each mood and its points. Names ignore case; moods in your
  notes that aren't listed count as 0, and the summary below lists them
  (click one to add it).

The page leads with the **state of mind graph**: each day's score over the
last 30 or 90 days, 1 year, or everything, with the baseline dashed and
the area above it green, below it red. Bars underneath show each day's
positive and negative points. Over a year the line becomes a 7-day average
(30-day for everything) with each day as a faint dot. Hover a day for its
moods; click to open it. Above the graph: the general vibe (average of the
last 7 days with a mood, like the journal dashboard's), the last 30 days'
average, days with a mood, and the most logged mood. Below it: every mood
with how often you logged it in the range (click one to mark its days on
the graph), and the average score by month and by weekday (days with a mood
only).

## Next steps / ideas

- Add tag/category fields to symbols for grouping.
- Add drag-to-reorder in settings.

## Releasing

1. Bump `version` in `manifest.json` and `package.json`, add a section to
   the version history below, and run `npm test && npm run build`.
2. Commit, then push an annotated tag named exactly the version (no `v`),
   whose message becomes the release notes:
   ```
   git tag -a 1.3.0 -F notes.md
   git push origin 1.3.0
   ```
   Or, from the GitHub website: Releases → "Draft a new release", create
   the tag (e.g. `1.3.0`) on `main`, write the notes, and publish.
3. The Release workflow builds the plugin and attaches `main.js`,
   `manifest.json`, and `styles.css` to the release.

## Version History

Every version is on the [releases page](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases).

### [v1.8.2](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.8.2): filter people by symbol

- The People page has a symbol filter: buttons at the top for each of your
  people symbols, plus **No symbol** for days someone is in the property but
  you didn't write about them.
- It filters the whole page. The people, their day counts, sorting and the
  days all follow it, so you can see who you hang out with most.
- A longer symbol like 🌐🆙 can now be listed as a people symbol of its own
  alongside 🌐.

### [v1.8.1](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.8.1): more people symbols

- The People setting for paragraph symbols now takes several, separated by
  spaces (e.g. `🌐 🍻`), so entries like hanging out show up on the People
  page too. Your current symbol carries over.
- Every symbol connects people the same way: anyone linked in an entry
  counts as connected that day, even if they're not in the property.
- Put your main people symbol first. Entries from the others only show when
  they mention someone.

### [v1.8.0](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.8.0): Daily Journal Atlas

- Symbol Atlas is now **Daily Journal Atlas**, since it's grown from a
  symbol picker into a whole journal system. The settings tab, sidebar,
  ribbon tooltip and notices use the new name.
- Commands are shorter now that the plugin name prefixes them: "Open symbol
  picker", "Open sidebar" and "Open symbol stats". The stats page is titled
  "Symbol stats".
- Nothing to migrate: the plugin ID is still `symbol-atlas`, so the plugin
  folder, settings, symbol index and hotkeys all stay as they are. Your
  atlas of symbols is still your Symbol Atlas.

### [v1.7.1](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.7.1): solid cards

- The cards on the stats, people, and mental pages (the graph, Moods, By
  month, the stats panels, and so on) now have a solid background, so they
  sit on top of any background pattern your theme draws, like a dot grid,
  instead of showing it through.

### [v1.7.0](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.7.0): mental page

- A new **Mental** page for your state of mind (turn it on in Settings →
  Symbol Atlas → Mental). Each journal entry's moods, from a frontmatter
  list like `stateOfMind`, add their points to a baseline of 5 for the
  day's score.
- The state of mind graph leads the page: 30 days, 90 days, 1 year, or
  everything, with the baseline dashed, the area above it green and below
  it red, and each day's positive and negative points as bars underneath.
  Longer ranges show a 7-day (or 30-day) average over faint daily dots.
  Hover a day for its moods; click to open it.
- Above the graph: the general vibe (last 7 days with a mood), the last 30
  days' average, days with a mood, and the most logged mood. Below it:
  every mood with its icon, points, and how often you logged it (click one
  to mark its days on the graph), and averages by month and weekday.
- Settings: the mood property, baseline, each mood's points, and a mood
  image path with `{mood}`. Moods in your notes that aren't listed show up
  in the settings summary, one click to add.
- Opens from the sidebar's **Mental** button or the "Open mental" command.

### [v1.6.3](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.6.3): page text follows your font size

- The stats, explorer, and people pages now use the font size from
  Settings → Appearance → Font size, the same size as your notes, instead
  of Obsidian's fixed interface size. Mention text on the explorer and
  people pages is exactly note-sized, and labels, chips, and headings scale
  with it.
- The sidebar keeps the interface font size, like the file explorer.

### [v1.6.2](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.6.2): calendar, take two

- The sidebar calendar is now built from the Calendar plugin's own markup
  and styles, so themes that restyle that plugin (dot colors, today's box,
  the header) restyle this one the same way.
- Word-count dots use that plugin's word count and rounding (one dot per
  full "words per dot", at least one for any entry), so with the same
  setting the dots match it day for day. Hover text still shows the
  Obsidian-style word count.
- Always six weeks per month, like the plugin.
- In narrow sidebars, dots stay on one line instead of stacking.

### [v1.6.1](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.6.1): calendar look

- The sidebar calendar now matches the Calendar plugin's sizing: bigger
  title with a short month name, bolder arrows, the same day spacing, and
  full-size dots that wrap to a second row instead of shrinking.
- Dots use the muted text color; days from other months are faded out.
- In narrow sidebars, dots pack closer so they still fit three to a row.

### [v1.6.0](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.6.0): people

- A People page, like the symbol explorer, for everyone in your journal:
  their icons, how many days you connected, and the people paragraphs you
  wrote about them. Opens from the sidebar's People button or the "Open
  people" command.
- People come from a frontmatter list (e.g. `PersonalConnections`) and
  from links in paragraphs logged with a people symbol (e.g. 🌐).
- Filter by people notes, plain names, or type (from `person/…` tags).
- Hovering a calendar day also lists who you were with.
- A People tab in settings, with a switch to turn it all off without
  losing its settings. Off by default.

### [v1.5.1](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.5.1): settings tabs and calendar dots

- The settings are split into tabs: Symbols, Sidebar & calendar, Journal
  and Stats page.
- Calendar dots can show words written instead of symbols logged, with a
  "Words per dot" setting. Hovering a day shows its word count.
- The calendar, and the rest of the sidebar, now fit narrow sidebars
  instead of running off the right edge.
- Wider fields for folders, formats and the template, and the "New symbol"
  row no longer gets squeezed.

### [v1.5.0](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.5.0): journal entries and calendar

- Symbol Atlas can create and open your journal entries itself, separately
  from the Daily notes core plugin, which stays free for other daily notes.
  New commands: "Open today's journal entry" and "Open previous/next journal
  entry".
- New settings under Journal → New entries: the folder new entries go in,
  a template (Daily notes variables like `{{date}}` and `{{title}}` work;
  leave it blank to let Templater fill new entries), confirming before
  creating, and the first day of the week.
- A month calendar at the top of the sidebar. Days with an entry show a dot
  per symbol logged; clicking a day opens its entry, or creates it.

### [v1.4.1](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.4.1): explorer button on the stats page

- The stats page has a telescope button at the top that opens the symbol
  explorer, like the explorer's button back to the stats page.
- Opening the stats page or the explorer when it's already open now
  switches to it properly instead of leaving focus on the current tab.

### [v1.4.0](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.4.0): symbol explorer

- **New symbol explorer**, opened from the sidebar's "Explore" button, the
  telescope icon on a stats card, or the "Open Symbol explorer" command:
  your symbols as cards (or icons) with entry counts on one side, and every
  entry for the chosen symbol, or for all of them, on the other.
  - Entries are grouped by day and rendered as markdown, with working links
    and hover previews. Click a date or the arrow to jump to the entry in its
    note.
  - Search symbols, sort them (most entries, recently logged, A–Z, atlas
    order), and filter to used or unused ones.
  - Search inside entries; matches are highlighted.
  - "Other notes" adds entries from notes that aren't daily notes.
- An entry now includes plain lines that continue it below the symbol's
  line. The index rebuilds once after updating to pick these up.
- The sidebar's button is now two: "Stats" and "Explore".

### [v1.3.1](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.3.1): stats page, journal stats, simpler sidebar

- **New stats page**, opened from the sidebar or the command palette: an
  activity heatmap, 30-day trend, coverage, symbols logged together, upkeep
  (untracked and dormant symbols), and a card per symbol with last logged,
  frequency, streaks, weekday pattern and recent entries.
- **Journal settings**: point the plugin at your daily notes folder and
  filename format (e.g. `[Journal] YYYY-MM-DD ddd`) so each note's date is
  read from its name.
- **Simpler sidebar** for quick inserting: a few totals, today's symbols, an
  "Open stats" button, and the symbols as a list or a grid of emoji buttons.
- Every stat can be shown or hidden in settings, and the sidebar's layout and
  descriptions have settings defaults.
- Symbols are counted from a saved index that updates as you edit, so
  there's no "Scan vault" button anymore. Counting is also more accurate:
  `📺::` is no longer counted inside `🧠📺::`.
- The sidebar uses Obsidian's interface font size (like the file explorer)
  instead of the larger editor text size.
- The chips in the sidebar are display-only; tapping them no longer inserts
  the symbol.
- Inserting from the sidebar works even when the stats page is the active tab.

### [v1.3.0](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.3.0): sidebar with stats, more reliable note source on mobile

- **Fix:** the "source note not found" notice that showed on every launch
  on iPad/iPhone. The startup sync used to run before Obsidian had finished
  indexing the vault (which takes longer on mobile, especially with
  iCloud), so the note looked missing even though it existed. The sync now
  waits until the vault is ready.
- **Fix:** the source note path and heading are now matched tolerantly:
  Unicode normalization differences between devices (iOS can store
  accented characters differently), letter case, a missing `.md`, and a
  note moved to another folder while the plugin wasn't running (matched by
  file name when it's unique). When a looser match is found, the saved path
  is corrected.
- **Fix:** an edit to the source note made while a sync was already
  running was dropped; it now re-syncs right after.
- New sidebar tab with statistics and the full symbol list.
- Symbols now track how many times they've been inserted.
- Manually managed symbols can now have a subtitle (add/edit dialogs).
- The picker also searches subtitles.
- Note parsing also accepts tab-indented sub-bullets mixed with spaces,
  task items (`- [ ] 🧭:: …`), and numbered lists (`1. 🧭:: …`).
- New commands: "Open Symbol Atlas sidebar", "Sync symbols from source
  note".
- Copying to the clipboard now reports failures instead of failing silently.

### [v1.2.1](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.2.1): symbol subtitles from note sub-bullets

When sourcing symbols from a note, a sub-bullet directly under a symbol
that doesn't itself contain `::` now becomes that symbol's subtitle,
shown under its name in the picker (see "Sourcing symbols from a note
instead" above). No settings changes — this only affects vault-note mode.

### [v1.2.0](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.2.0): toolbar icon, auto-inserted suffix, and note-sourced symbols

- The command now has a proper icon (smiley-plus) instead of a generic
  question mark in the command palette / toolbar.
- New setting: text to automatically insert after each symbol (e.g. `::`),
  so you don't have to type it by hand every time.
- New **Symbol source** setting: instead of managing symbols only in the
  settings tab, you can point the plugin at a note plus a `##` heading in
  your vault and it mirrors the `- <emoji>:: <descriptor>` list items under
  it automatically, syncing whenever you save the note. See "Sourcing
  symbols from a note instead" above.
- Editing and deleting a symbol now use proper in-app dialogs instead of
  browser prompts, and delete/import ask for confirmation first.
- Requires Obsidian **1.6.6** or newer (bumped from 1.1.0) — the note-source
  feature relies on newer Obsidian APIs.

### [v1.1.0](https://github.com/Tigertenzin/obsidian-symbol-atlas/releases/tag/1.1.0): first release, with search by emoji name

The picker now matches against both your descriptor text AND the emoji's
official Unicode name (e.g. typing "brain" will find 🧠 even if your
descriptor is "Deeper Thoughts"). This uses the small `gemoji` package to
look up names, and works for multi-emoji combos too (e.g. "🧠📺" matches
"brain" or "television").
