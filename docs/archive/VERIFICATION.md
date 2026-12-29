> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. Current: the user guide, `docs/guide/`, and `docs/testing/manual-checks.md`.

# User guide: verification notes

Working notes, not a guide page (not in llms.txt or llms-full.txt).

Checked on 7 December 2026 (UTC) against the live install, version 0.1.0, which already has D75. This install calls bundles "memory vaults". Signed in as the install's only member, an install admin. Chrome window: desktop width only.

## Stage 3: get_guide procedures compared with the guide
All five topics (conventions, query, save, sync, meeting) were read from the live server. They agree with the guide's AI pages on:
- showing the person each change and waiting for a yes;
- citing pages;
- contradictions;
- sources being read-only;
- never writing the index or log;
- undo only when asked;
- stale saves;
- the 200-character description and size limits;
- source ids and filing a source once;
- Drive being read by the AI app, not by 10x Wiki.

Conflicts and gaps:
1. **conventions** gives the roles as "viewer reads; contributor also saves and undoes", and leaves out Admin (managing members, removing sources). The guide describes all three.
2. **conventions** says "Never delete a page, except in an undo." The web app lets contributors delete pages. The guide now says the AI doesn't delete pages, and sends people to the web app.
3. **query** only offers to file an answer built from two or more pages. The guide matches; noted because people may expect it after any answer.

## Stage 4: walked live

| Page | Result |
|---|---|
| web/find-your-way-around | Matches. Added: another memory bank's tree shows "Loading…" for about a second. |
| web/browse | Matches. |
| web/read-a-page | Matches (properties, locks, right panel). |
| web/search | Matches. The `/` key didn't reach the page from the test tool, so search was opened by clicking it. |
| web/create-a-page-or-folder (page) | **Walked.** Matches. Added: a web-made page is recorded as "from a conversation (/save)", and Kind defaults to Reference. Folder not walked. |
| web/edit-a-page | **Walked.** Matches: Unsaved changes, dot in tree and tab, Saving…, "Saved · 05:33 UTC", "No changes to save", Web chip, note in History. Fixed: "Editing. Press Escape when you're done." is read out to screen readers only; on screen it shows **Editing**. |
| web/undo-a-change | **Walked.** Matches word for word. Fixed: the right panel's Undo is an arrow icon, and you land on History. |
| troubleshooting/undo#conflict | **Seen live**, word for word. |
| web/delete-a-page | **Walked.** Matches word for word. |
| web/see-history | Matches. |
| web/keyboard-shortcuts | Matches the `?` dialog. The guide adds Home, End, Enter and the editor keys from the code. |
| members/invite-someone | Form matches. Not submitted. |
| members/create-a-memory-bank | Form matches. Not submitted. |
| members/add-someone-to-a-memory-bank, change-a-role, remove-… | Members tab matches. Not submitted. |
| install/name-your-memory-banks | Matches. |
| install/check-health | Matches all eight checks. Fixed: the deeper check link is **Make a read-only token**, and expiry is **7 days**. |
| members/read-the-audit-log | Filters match. **Older entries** not seen (only 3 entries). |
| export/download-everything, clone, restore | Pages match. Nothing downloaded, no clone link made, nothing restored. |
| install/set-up-sign-in | Only the "Sign-in is set up" page could be seen (the install is set up). |
| install/repair-sign-in | Repair page matches. Not run. |
| install/install-10x-wiki | Followed literally: no installer is online (10x-wiki-installer returns 404). The page's "Not available yet" is right. |
| web/sign-in-and-out | Sign-in and signed-out pages match (fetched signed out). Not signed out or in: that needs an emailed code. |
| connect/claude | **Changed in Claude.** Settings → Connectors now opens **Plugins → Your plugins**. **Add → Add custom connector** asks only for **Server URL**, then **Continue** (no name field, no Add). Steps rewritten. The existing connector works. Steps after Continue weren't walked: they need the emailed code. |
| connect/other-mcp-clients | Fixed: the resource metadata is at `/.well-known/oauth-protected-resource/mcp`. `/mcp` without a token answers 401 with `WWW-Authenticate`. |
| ai/* (ping, whoami, list_bundles, get_guide, search, read, changes) | Called live. Refusals match the troubleshooting entries word for word, in the install's word. See the app finding below. save and undo through the AI weren't run. |

## App findings (fixed after the walk, D76; not yet deployed)
1. **The naming note doesn't reach Claude from `whoami` or `list_bundles`.** Both put it in their text reply, but they also send structured data without it, and Claude passes only the structured data to the model. Only `get_guide` (whose data includes the text) reaches it. The same applies to `whoami`'s "Signed in to 10x Wiki as …", `ping`'s "pong (…)" and the "[undone]" marks in `changes`. The guide now describes what the person sees, and tells agents to read the word from `get_guide`.
2. Pages made on the web are filed as `origin: save` with `session:<date>` and `generated.by: /save`, so they read "from a conversation (/save)".
3. The signed-out page says "Your memory banks are as you left them." in the default word. This is by design for pages before sign-in, but this one follows a signed-in session.

Fixed on 7 December 2026 at Shahed's request (D76):
- `list_bundles` now carries the naming note in its data (`note`), so Claude's model sees it. `whoami` keeps its data as it was: adding a field broke apps that were already connected (they keep the old output schema), so it was taken out again.
- Web-made pages read "Written on *date*, in a conversation or the web app" and "saved by a person or their AI (/save)". The page format is unchanged.
- The signed-out page says "Everything is as you left it.", so it needs no word.
- Admin → People now says an admin has no role by default, and that giving yourself one is recorded (D31).
- Description fields allow 200 characters, as core does.
- The setup page no longer links into the private repository.
- The installer's update page says "Memory banks".
- The conventions guide names all three roles.

## Not verified
- Phone layout (the window couldn't be resized).
- Signing in and out, setup, repair, install and update: these need an emailed code, a Cloudflare token or a fresh install.
- Invites, role changes and removals; download, clone and restore; removing a source; creating a folder; the "someone else changed the page" flow.
- Saving and undoing through an AI.
- ChatGPT, Claude desktop and phone, and other MCP clients.
