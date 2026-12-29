> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. Current: the user guide, `docs/guide/`.

# Guide stage 5a: walk under wrangler dev

Working notes, not a guide page. Stage 5a of `docs/DOCS-PLAN.md` (D165).

Walked on 16 December 2026 (UTC) on `wrangler dev -c wrangler.screens.jsonc` (version 0.5.0 plus D162 to D164), after `/__dev/seed` and `/__dev/skills`. The install says "memory bank". Signed in through the dev sign-in as sam@example.com (install admin, admin of the skills bank) and ana@example.com (contributor on the skills bank, admin of Leadership). AI calls went through `/mcp` with a token from the same sign-in. Each page was also read against the code named.

| Page | What was checked | Result |
|---|---|---|
| `web/find-your-way-around.md` | Left panel: **Skills** under the tree, then "1 memory bank" and the hide button (`shell.ts`). Footer: "Connect your AI app to …", "10x Wiki 0.5.0", edition, copyright, licence links (`views.ts` `footer`) | Matches |
| `web/read-a-page.md` | A plain note saved through `save`: no Properties block, title from its `#` heading; callout box with its title; `![[whiteboard.png]]` "Embedded file not shown"; `![[Launch plan]]` "Embedded note not shown here"; the HTML comment as "Hidden note in this page"; a titled link as "Link notes" (`markdown.ts`) | Matches |
| `web/read-a-page.md` | `[[Launch plan]]` links to `memory/Launch plan.md`, by file name; `[[Missing page]]` links too and opens "There's no page…" | The page view passes no page list, so a missing link isn't marked. The guide says what happens |
| `web/edit-a-page.md`, `troubleshooting/saving-and-editing.md` | The plain note has no Edit button; `/edit/…` answers 409 "This page has no details block (frontmatter), so it can't be edited here. Ask your AI to fix the page first." A page with frontmatter has Edit | Matches |
| `web/see-history.md`, `concepts.md` | Chips **AI**, **Web**, **Obsidian** with the device name, **Members** (`forms.ts` `changeChips`) | Read against the code; no Obsidian device in dev |
| `web/delete-a-page.md` | **Admin → Health** has a **File names** line ("Every page and source has a name people can read."); `stuckConfirm` text | The line matches. A file with hidden characters in its name can't be made through the app now: the confirm text was read against `forms.ts` |
| `members/read-the-audit-log.md` | "sam published the skill weekly-pipeline-review v1" in the log; rollback and retire detail read from `skills-publish.ts`; reach and out-of-date lines from `forms.ts` `auditLine` | Matches |
| `export/download-everything.md` | The zip has `bundles/skills/skills/…`, `bundles/skills/drafts/skills/…`, `CATALOG.md`, `RESOLVER.md` | Matches |
| `export/restore-a-memory-bank.md` | Restoring the skills bank from that zip: 400 "Nothing was restored. This 10x Wiki already has a skills bank, and an install has one only." | Matches. The message shows "Nothing was restored." twice. A successful skills-bank restore says "0 pages and 0 sources" (`restoredView` ignores `skillDrafts`): the guide says so |
| `members/personal-memory-banks.md` | The download page: "It includes personal memory banks. Like an export of every mailbox…" | Matches |
| `skills/check-skills-health.md` | As ana: no Health tab; `/skills/health` answers 403 "You can't do that here. Only the skills bank's admins can do that." As sam: "Nothing to look at" | Matches |
| `ai/find-your-memory-banks.md` | `list_bundles` as ana, connected with the default reach: "Leadership …, your role: viewer through this connection (own role: admin)", and the note with the Allow link | Matches |

Not walked: `install/update-10x-wiki.md` (no update to run in dev), `limits.md` (read against `worker.ts` `MAX_MCP_BODY` and `DEVICE_RATE`, `sync.ts` `SYNC_LIMITS`, `skills-layout.ts`, `health-check.ts` `MAX_FINDINGS`, `index.ts` `BRIEF_BYTES`), and the reference pages (glossary, concepts, FAQ, security and privacy, coming later), which have no screens.

Found on the way, for later fixes (not in this stage):
- The web page view doesn't pass the memory bank's page list to the renderer, so `[[Name]]` doesn't find a note in another folder, and a missing link isn't marked.
- `restoredView` shows "0 pages and 0 sources" for a skills-bank restore, not the drafts.
- The restore refusal repeats "Nothing was restored."
