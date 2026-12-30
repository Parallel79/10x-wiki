# Read a page

**Who this is for:** every member.
**Role needed:** any role on the page's memory bank.

## Before you start
- Open the page from the tree, a memory bank's page list, or search.

## What's on a page
1. **Breadcrumbs**: "Memory banks / *memory bank* / *page*".
2. **The title**, then **the description** under it.
3. **Properties** (folded on a phone, open elsewhere), with these rows:
   - **Sources**: what the page came from:
     - a source in raw/ ("source, read-only") opens the source;
     - another page opens that page;
     - "Written on *date*, in a conversation or the web app" means it was written in a chat with an AI, or on the web, not from a file.
   - **Also called**: other names for the subject.
   - **Kind**: Reference, Decision, Person, Project, Meeting, Process or Note, or whatever the AI chose.
   - **Filed**: when, and how, for example "4 December 2026, from a source (/sync)" or "7 December 2026, saved by a person or their AI (/save)".
   - **All properties (*n*)**: every property the page has, including ones not shown above.
4. **The text**.
5. **The path** at the bottom, such as `memory/pricing.md`.

The lock next to a property means "Kept exactly as filed. Ask your AI to change it." Only the title and description can be changed in the web app, by contributors and admins.

![A page in the web app: its title and description, the Edit button, its Properties with its source, then its text](../images/read-a-page-desktop.png)

## Links and pictures
- A link to another page or source in the same memory bank opens it directly.
- If a page's link addresses are too long in total, the rest of its links show as plain text, and a line above the text says so. The saved page doesn't change. Few pages come near this. See [Limits](../limits.md#pages-and-sources).
- A link to a website or email address first shows **You are leaving this memory bank**, with the full address.
  - "Pages are written by AI from your sources, so check the address before you go. The other site won't be told which page you came from."
  - Press **Continue to *site*** to go, or **Back to the page**.
- **Pictures are never loaded.** A placeholder names the picture instead. This stops a page from leaking what you read to another site.
- A link 10x Wiki considers unsafe shows as plain text. One it can't open shows **This link can't be opened** ("Only web and email links can be followed from a page.").

![The same page on a phone, with the Edit button at the top](../images/read-a-page-phone.png)

## Obsidian notes
Some pages are people's own notes, synced from Obsidian. They show as Obsidian shows them, with these differences:
- **No properties.** A plain note has no **Properties** block. Its title is its first `#` heading, or else its file name.
- **[[Wiki links]]** open the note with that file name, as Obsidian finds it: `[[Launch plan]]` opens `Launch plan.md` in the same folder, or elsewhere in the memory bank if it isn't there. `[[people/Ana]]` opens the path you wrote. `[[Launch plan|the launch]]` shows "the launch". If there's no such note, the words are grey with a dotted underline and aren't a link. A health check lists links like that.
- **Callouts** (`> [!note]`, `> [!warning]` and the others) show as coloured boxes with their title.
- **Embeds are never pulled in.** `![[a note]]` shows "Embedded note not shown here", with a link to the note. An embedded picture or file shows "Embedded file not shown", with its name: attachments aren't synced or shown.

## Things an AI reads that the text doesn't show
Nothing an AI reads is hidden from you:
- **Hidden note in this page.** Text in a page that Markdown would hide (an HTML comment) shows in a box: "It doesn't show in the text, but an AI reading the page reads it."
- **Link notes.** Titles on a page's links, which don't show in the text, are listed under it.
- **Characters people can't see.** A source that holds them says "This source holds characters people can't see." They show as ⟨U+…⟩. The file keeps them, and an AI reading it reads them.

## Sources
Opening a source shows it as filed: "Source, read-only. Kept exactly as it was filed, in raw/. Pages cite it; nobody edits it."

## The log
**Full log** shows the memory bank's log: one line per change, grouped by day, such as "save Onboarding steps: 1 page created (bo)". It's written by 10x Wiki and is read-only.

## If it didn't work
- "This file's name has hidden characters": the file was saved before names were checked, and it can't be opened. A memory bank admin can delete it: see [Delete a page](delete-a-page.md#a-file-that-cant-be-opened).
- "There's no page *path* in *memory bank*": [Reading and access](../troubleshooting/reading-and-access.md#no-such-page).
- "You don't have access to that memory bank, or it doesn't exist": [Reading and access](../troubleshooting/reading-and-access.md#no-access).
