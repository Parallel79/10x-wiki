> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. Current: the user guide, `docs/guide/`.

# User guide, stage 1: inventory and outline

*6 December 2026. For Shahed's review. No guide pages are written yet.*

## What this describes

The deployed app is branch `shahed-p79/ui-build`: commit e322095, which holds S6–S8 and UI stages 1–3. It also has the uncommitted D74 change ("New bundle" in the left panel). The live install's newest deployment is version `67fde3d7`, made after e322095, so I've assumed it includes D74. Please confirm.

`docs/UI-SPEC.md` exists only on that branch.

Sources read:
- `docs/SPEC.md`, `docs/UI-SPEC.md`, `docs/DECISIONS.md` (D1–D74), `docs/PLAN.md`, `docs/INSTALL-NOTES.md`, `docs/DOC-CHECK-2026-12-04.md`.
- The three existing pages in `docs/user-guide/`.
- The code: `packages/core`, `packages/surfaces/{web,web-editor,mcp}`, `apps/worker`, `apps/installer`.

---

## 1. Roles

There are two layers. An install role says what you can do in the whole 10x Wiki. A bundle role says what you can do in one bundle.

| Layer | Role (as the app shows it) | Can do | Where it's set |
|---|---|---|---|
| Install | **Member** | Sign in. Use the bundles they have a role on. Has a personal bundle. | Admin → People (install admins) |
| Install | **Admin** (install admin) | Everything a member can. Plus: invite people, set install roles, remove people, see all bundles in Admin → Bundles, create bundles, manage members of any bundle (including personal ones), read the audit log, download everything, get clone links, restore, use Health, run `/setup?repair=1`. **Reading a bundle's content needs a bundle role, which they can give themselves. That grant is recorded in the audit log and, for a shared bundle, in its history (D31, D37, D49).** | Admin → People |
| Bundle | **Viewer** | Read, search, see history. | The bundle's Members tab |
| Bundle | **Contributor** | Viewer, plus edit, create and delete pages, and undo changes. Through the AI: `save` and `undo`. | Members tab |
| Bundle | **Admin** (bundle admin) | Contributor, plus manage the bundle's members (shared bundles only) and remove a filed source. | Members tab |

More rules:
- A personal bundle's owner is always its Admin. They can't share it; only install admins give roles on it.
- A bundle always keeps at least one Admin.
- The install always keeps at least one install Admin. Nobody can remove themselves from the install.
- An AI acting for a person gets the lower of its own role and the person's role. In practice it acts as the person.
- The app decides which buttons to show from one role table, and the server checks every request (D51).

## 2. User-facing features

### 2.1 Signing in and out (everyone)
- `/sign-in`: "Sign in", then **Continue with email**. Cloudflare Access emails a one-time code. Only members get in.
- Not a member: "<email> isn't a member of this 10x Wiki", with **Sign in with another email**.
- Install not set up yet: "Sign-in is not set up yet", with **Set up sign-in** (goes to `/setup`).
- **Sign out** is in the account menu. It ends at "You're signed out". It doesn't end Cloudflare Access's own 24-hour sign-in, so on a shared computer the next person may get straight back in (D45, still open).
- Signing in on a second browser keeps the first one signed in (D60).
- A web session lasts 30 days. Your membership is checked again on every request, so a removed person is out at once.
- Invite links have the form `/sign-in?next=/b/<bundle>`.

### 2.2 The web app: layout (everyone)
- **Header:** ☰, "10x Wiki", the theme switch (System, Light or Dark; remembered per browser), `?` for shortcuts, and the account menu (email, Admin for install admins, Sign out).
- **Left panel:**
  - Search box: typing filters the loaded tree by title; Enter runs a full search, scoped to the current bundle.
  - Buttons **Page**, **Folder** and **Bundle** (screen-reader names "New Page" and so on). Page and Folder show only for writers; Bundle shows only for install admins (D74).
  - The tree: your personal bundle first, then A to Z; folders, then pages. It loads one level at a time, 300 items with "Show 300 more". Pages the index marks as needing fixing get a mark.
  - The panel can be resized and hidden. Its open state is remembered per person per browser and cleared on sign-out.
  - It never lists `index.md`, `log.md` or raw/.
- **Content pane:** the page, its properties block, the body, and the path at the bottom. The footer shows "Connect your AI app to `<install>/mcp`." and the version.
- **Right panel "Page and bundle":** closed by default; the ⋯ button or Mod-Shift-\ opens it.
  - On a page: History (last 10 changes, Undo for writers), **Full history**, the path with **Copy link**, **Delete page** for writers.
  - On a source: the path, Copy link, and **Remove source** for bundle admins.
  - In a bundle: About (For, Your role), Recent changes (5 newest from the last 30 days), Log (last 8 lines, read-only) with **Full log**, Members for those who manage them, New page for writers.
- **Keyboard shortcuts** (`?` lists them):

| Key | What it does |
|---|---|
| Mod-S | Save |
| `e` | Edit |
| Esc | Leave edit mode or close panels |
| `/` | Go to the search box |
| Mod-\ | Show or hide the left panel |
| Mod-Shift-\ | Show or hide the right panel |
| `?` | List the shortcuts |
| Arrow keys, Home, End, Enter, type-ahead | Move around the tree |
| Mod-Z, Mod-Shift-Z or Mod-Y, Mod-B, Mod-I, Mod-K (link), Mod-Enter (line break) | Editor keys |

- **Phone:** the left panel is a drawer behind ☰ and the right panel is a full-screen sheet behind ⋯. The properties block starts folded. On a tablet the left panel starts hidden.
- Reading works without JavaScript. Editing needs it.
- All times are shown in UTC (D73).

### 2.3 Reading (everyone with a bundle role)
- **Home "Your bundles":** cards with chips (Personal, your role), the description and "For: …". With no bundles: "You're not in any bundle yet".
- **Bundle view:**
  - The name, chips, description and New page.
  - Tabs: Pages (with a count), History, and Members if you manage them.
  - The page list, About this bundle, Recent changes and Full log.
  - An empty bundle says "No pages yet" and suggests what to ask your AI.
- **Page view:** breadcrumbs, the title, the description as the lede, the properties block and the body.
  - Properties rows: Sources, Also called, Kind and Filed. "All properties (n)" lists every field.
  - Locked rows carry the tip "Kept exactly as filed. Ask your AI to change it."
- **Sources (raw/):** shown read-only, as filed.
- **The log** (`memory/log.md`) is read-only. `memory/index.md` sends you to the bundle view.
- **Search** (`/search`):
  - Every word must match, and word starts count ("price" finds "pricing").
  - Up to 50 results, with matching words marked.
  - It can be narrowed to one bundle, with a "Search all bundles" link.
  - With no results: "No pages match "…"".
- **Leaving step** for outside links: "You are leaving this bundle", with **Continue to <host>** and **Back to the page**. Images in pages are never loaded; a placeholder names them.
- A viewer sees no editing controls at all, and gets the chip tip "You can read and search here. Ask a bundle admin to change pages."

### 2.4 Writing (contributors and bundle admins)
- **Edit in place:** **Edit**, `e`, or the pencil by the title or description.
  - The title and description become fields; the body becomes the editor, with its toolbar and link panel.
  - Tables, raw HTML and anything else that wouldn't survive unchanged become locked blocks.
  - "What did you change?" is optional and goes into History.
  - Save with **Save** or Mod-S. There is no autosave.
  - Leave with **Done** or Esc. If there are unsaved changes, you're asked first: **Save**, **Discard my changes** or **Keep editing**.
  - Unsaved changes show a dot in the tree and the tab title.
- **Save states** (the save bar):

| State | What the bar says or offers |
|---|---|
| Unsaved | "Unsaved changes" |
| Saving | "Saving…" |
| Saved | "Saved · time" |
| Nothing to save | "No changes to save" |
| Stale (someone else changed the page) | **Save over theirs** or **Discard mine**; their version shows in the right panel |
| Read-only | **Copy my text** |
| Bad format | The core message |
| Busy, or storage not answering | **Try again** |
| Deleted while you edited | **Copy my text** |
| Signed out | **Sign in** (opens a new tab), then **Try again** |
| Form expired | **Try again** |
| Connection dropped | **Try again** |

- **New page** (`/b/<bundle>/new`):
  - Fields: Title, Description, Kind, File name and the body.
  - Kind is one of Reference, Decision, Person, Project, Meeting, Process or Note.
  - File name defaults to `memory/` plus a name made from the title; folders are allowed.
  - The button is **Create page**. A taken file name is refused, and your text is kept.
- **New folder:**
  - The name must use lower-case letters, digits and hyphens.
  - The folder shows "empty: add a page to keep it" until a page is saved in it. Nothing is written before then.
- **Delete page:** a confirm step ("It leaves the bundle's index and search. It stays in the bundle's history, and Undo brings it back."), then **Delete page**.
- **History:** the latest 100 changes, which can be narrowed to one page. Each change shows who, the trigger (AI, Web or Scheduled), when and the summary. There is no diff view.
- **Undo:** a confirm step ("Undo "<summary>"?"), then **Undo this change**. It's refused if a later change edited the same pages. An undo is itself a change and can be undone.
- **Remove source** (bundle admins): a confirm step that lists the pages citing the source, then **Remove source**. It's logged and undoable, and the file stays in history.
- The banners after a form: Saved. / Nothing changed, so nothing was saved. / Page created. / Page deleted. / Source removed. / Undone.

### 2.5 Members and bundles
- **Bundle Members tab** (that bundle's admins, or install admins):
  - "Add someone": Email and Role (Viewer, Contributor or Admin), then **Add**.
  - A list where you can change roles (**Save**) or **Remove** people.
  - The sign-in link to copy (**Copy link**).
  - Only people who are already install members can be added here.
- **Admin → People** (install admins):
  - "Invite someone": Email, Install role (Member or Admin), "Also add to bundle (optional)" and "Role there", then **Invite**.
  - The app then shows the sign-in link and a suggested message. "Inviting adds them to the member list; no email is sent."
  - The People list: change install roles, or Remove. Removing someone ends their sessions; their personal bundle stays.
- **Admin → Bundles:**
  - The list shows admins, member count and when each bundle was created. Personal bundles say "giving anyone a role here is recorded in the audit log".
  - **Create bundle**: Name, "What goes in it", "Who it's for" and First admin. Names must be unique.
- **Admin → Audit log:** filters (Everything, Personal bundle access, Members and roles, Bundles created, "Downloads, clone links and restores"), 50 entries at a time with Older entries.
- **Personal bundle:**
  - Named "Personal (<email>)". It's made the first time the person lists their bundles, on the web or through the AI.
  - Its owner reads "Your own notes. Other members can't see them. Like a work inbox, it belongs to the company…".
  - Anyone else given a role sees "Personal notes of <owner>."

### 2.6 Download, clone and restore (install admins)
- **Admin → Download → Download everything:**
  - One zip: README.txt, manifest.json, `bundles/<folder>/` with each bundle's files, and audit-log.json.
  - It includes personal bundles. It's recorded in the audit log before it starts.
  - The page shows the last download. After 7 days without one, the home page shows a reminder.
  - It's manual only, and the customer keeps the copy.
- **Clone a bundle with its history:** a git command with a read-only token that works for 10 minutes and is shown once. It's recorded in the audit log.
- **Restore a bundle from a zip** (`/admin/restore`):
  - It always restores into a new bundle. If the name is taken, it's called "<name> (restored <date>)".
  - Roles come back only for people who are members of this install. The person restoring gets no role.
  - Many refusals, listed in section 4.

### 2.7 Install, setup, health and updates (install admins, or the installer)
- **Installer** (`apps/installer`): a start page with five steps (Cloudflare account, Workers Paid, Zero Trust, token, install), the Install form, an Installed page, an Update page and an Updated page.
  - **It isn't hosted anywhere yet** (D62 needs your approval).
- **`/setup`:** sets up sign-in for an install deployed some other way.
  - Fields: Cloudflare token, Email, and "I have Workers Paid: carry on anyway" when it's needed.
  - Once sign-in is set up, it offers only **Repair sign-in** (`/setup?repair=1`).
- **Admin → Health:**
  - Checks: sign-in settings, sign-in provider, sign-in session storage, save ordering, member list, storage test save, last download, version.
  - Each check shows Working, Needs attention, Broken or Not checked.
  - The deeper check ("Check the sign-in settings in Cloudflare") needs a read-only token.
- **Update notice:** "Version X of 10x Wiki is out" with **Update to X**, shown to install admins on the home and admin pages.
  - It appears only on installs the installer deployed. **It isn't one click** (D67 needs your decision).

### 2.8 The AI connection (everyone)
- The address is `https://<install>/mcp`. The footer shows it.
- A consent page appears on every connection: "Connect <app> to your 10x Wiki?", "Published by <domain>" or "This app registered itself; its name is not verified", then **Continue** or **Cancel**. Then the emailed code.
- One scope (`wiki`). An access token lasts one hour; the connection lasts 30 days, then you sign in again.
- Removing a person ends their AI connections on their next request.
- A chat connected before an update keeps the old tool list; reconnecting reloads it (D34).
- **Verified live: Claude on the web only (D27).** Claude desktop, Claude on a phone and ChatGPT haven't been tried. The ChatGPT steps in INSTALL-NOTES (Developer mode) are untested.

## 3. MCP tools (9)

| Tool | Input | What it does | Role |
|---|---|---|---|
| `ping` | none | Checks the server answers; returns the version | any signed-in member |
| `whoami` | none | "Signed in to 10x Wiki as <email>." | any |
| `list_bundles` | none | Your bundles with id, role, description, audience. Makes your personal bundle on first use | any member |
| `get_guide` | topic: conventions, query, save, sync, meeting | The procedure text | any |
| `search` | query, bundles? | Up to 50 hits; every word must match | viewer |
| `read` | bundle, path | Content and revision | viewer |
| `save` | bundle, changes[{path, content or delete, base_revision}], source_id?, summary | One change, all or nothing; index and log updated for you | contributor |
| `changes` | since? (default 7 days), bundles? | Change records, newest first | viewer |
| `undo` | bundle, change_id | A new change reversing it | contributor |

There is no member administration and no source removal through MCP (spec 8, D36). Refusals come back as "Refused (<code>): <message>".

## 4. Errors and refusal messages

Exact wording from the code. Each becomes a troubleshooting entry.

### 4.1 Core refusals (the AI and the web app both see these)

| Code | Message |
|---|---|
| not_signed_in | "Sign in again." · "This token is the web app's. Connect your AI app to sign in." |
| not_a_member | "<email> is not a member of this 10x Wiki." |
| no_access | "You don't have access to that bundle, or it doesn't exist." |
| read_only | "You can read this bundle but not change it. Ask its admin to make you a contributor." · "Only the bundle's admins can do that." · "Only an install admin can do that." · "Only an install admin can give someone access to a personal bundle." · "Only the bundle's admins can manage its members." |
| stale | "Someone changed these pages since you read them (<paths>). Read them again, redo your edit on the new text, and save again. Nothing was saved." |
| conflict | "Can't undo: later changes edited the same pages (<paths>). Undo those first, or edit the pages by hand. Nothing was changed." |
| already_undone | "That change was already undone." |
| locked | "Someone else is saving to this bundle right now. Try again in a moment." |
| unavailable | "Storage is not answering right now. Nothing was saved. Try again in a minute." · "The audit log isn't answering, so nothing was changed / downloaded. Try again in a minute." |
| duplicate_source | "This source is already filed in this bundle, by change <id> on <date> ("<summary>"). Undo that change first to file it again." |
| unknown_topic | "No guide called "<topic>". Topics: conventions, sync, query, save, meeting." |
| not_found | "There is no page <path> in this bundle. Read memory/index.md for the list." · "There is no such change in this bundle. Use changes to find its id." · "There is no source <path> in this bundle." · "That person isn't a member of this bundle." · "That person isn't a member of this 10x Wiki." · "There's no such bundle." |
| bad_format (saving) | "Nothing was saved. Fix these and save again:" followed by the problems in 4.2 · "A save may hold at most 100 pages." · "<path>: too large (n KB)." · "The save is too large in total (n MB)." · "<path> is generated after every change. Don't write it." · "Pages go under memory/ and sources under raw/." · "…already filed with different content, and sources in raw/ are read-only. File the new version under a new name." · "Nothing was saved: those sources are already filed and the save has no pages…" · "since must be an ISO date or time, such as 2026-12-01." · "That change only added sources, regenerated the index or recorded a membership change; there is nothing to undo." |
| bad_format (editing on the web) | "Only wiki pages under memory/ can be edited here…" · "This page has no details block (frontmatter), so it can't be edited here. Ask your AI to fix the page first." · "There's already a page called <file> in this bundle. Choose another file name." · "Only wiki pages under memory/ can be deleted. Sources are removed by a bundle admin." · "Only a source in raw/ can be removed this way. Pages are deleted with save." |
| bad_format (members) | "That isn't an email address." · "Choose Viewer, Contributor or Admin." · "Choose Member or Admin." · "Choose a role for the bundle." · "<email> isn't a member of this 10x Wiki yet. Only an install admin can invite someone new." · "<email> is already a member. Change their role in the list below, or add them to a bundle from its Members tab." · "The owner of a personal bundle always keeps Admin on it." · "The owner can't be removed from their personal bundle." · "A bundle needs at least one admin. Make someone else an admin first." · "This 10x Wiki needs at least one install admin. Make someone else an admin first." · "You can't remove yourself. Ask another install admin." |
| bad_format (bundles) | "Nothing was created. Fix these: …" · "There's already a bundle called <name>. Choose another name." · "<email> isn't a member of this 10x Wiki yet. Invite them first, from People." |
| bad_format (restore) | About 15 messages: no manifest, damaged manifest, not made by Download everything, made by a newer version, no bundles, bundle not in the zip, files that can't be restored (with a list), pages that break the page rules, missing cited sources, a file that won't unpack, and "That zip is larger than 32 MB". |
| setup | "That token can't see this 10x Wiki in Cloudflare…" · "Sign-in is already set up. To set it up again, choose Repair sign-in." · "Type the email address you'll sign in with." Plus the Zero Trust and Workers Free messages. |

### 4.2 Page-format problems (`save`, and the web app's checks)
- "<path>: "type" / "title" / "description" is missing or empty."
- ""description" is over 200 characters."
- ""sources" needs at least one entry."
- "source "…" must be a raw/ path, a memory/ page or session:YYYY-MM-DD."
- ""…" is generated and can't be a source."
- ""origin" must be sync, save or query."
- "a filed answer (origin: query) may cite only memory/ pages."
- ""generated" needs by (/sync, /save or /health-check) and at (YYYY-MM-DD)."
- ""aliases" must be a list of text."
- The path rules: 1 to 300 characters; no backslashes or control characters; no empty, `.` or `..` parts; no hidden files.

### 4.3 Web pages and banners
- "You don't have access to that bundle, or it doesn't exist" (the same for a bundle that doesn't exist, A4)
- "You can't do that here"
- "There's no page <path> in <bundle>"
- "There's nothing here"
- "Storage isn't answering right now"
- "Something went wrong"
- "This link can't be opened"
- "This form can't be sent"
- "Someone else is saving to this bundle right now"
- "Sign-in didn't work", with one of: "This sign-in link no longer works. Start again." · "Sign-in was cancelled, or the code didn't arrive."
- "Not saved. Someone changed this page while you were editing." (the no-script edit page)
- "The page text didn't arrive."
- "Not created." variants
- "Not deleted. The page changed after you opened Delete."
- "Not undone."
- "Nothing changed."
- "Not created." (bundle)
- "No clone link was made."
- "Nothing was restored."
- "That form wasn't understood. Reload the page and try again."

### 4.4 The save bar
The 12 states in 2.4, each worded as "Not saved. … Your text is kept."

### 4.5 Connecting an AI
- "This sign-in link no longer works. … Start connecting again from your app."
- "This app could not be verified. Try again later."
- "Sign-in failed"
- "Not a member"
- "Sign-in is not set up for this install." (503 on `/mcp`)

### 4.6 Installer, `/setup` and Health
The messages are listed in `docs/user-guide/installing.md` ("Things that can stop you") and in the doctor table. I'll check each against the code in stage 2.

## 5. Settings

- **Per install** (Worker secrets, set by the installer or `/setup`, never by hand in the normal path): `ACCESS_ISSUER`, `ACCESS_CLIENT_ID`, `ACCESS_CLIENT_SECRET`, `INSTALL_ADMINS` (seeds the first admin once). Plus the plain setting `INSTALLER_URL`.
- **Per bundle:** name, "What goes in it" (description), "Who it's for" (audience), and members with roles. **There's no screen to rename a bundle or change its description after it's created.**
- **Per page:** title and description (editable on the web), and the body. Every other property is shown but locked. Kind and file name are set once, at creation.
- **Per browser:** the theme, the left panel's width, which panels are open, and open folders.
- **No per-user settings** on the server.

## 6. Limits

| Limit | Value |
|---|---|
| Page | 256 KB |
| Source | 5 MB |
| One save | 100 pages, 20 MB |
| Description | 200 characters (the New page field allows 300, but core refuses over 200) |
| Search results | 50 |
| History | latest 100 changes, no paging |
| Audit log | 50 entries per page |
| Tree | 300 items per level per load |
| Restore | 32 MB upload, 5000 files and 32 MB per bundle |
| Form body | 4 MB |
| Clone link | 10 minutes |
| Web session and AI connection | 30 days |
| Sign-in attempt | 10 minutes |
| Artifacts repo | 1 GB |
| Cost | Workers Paid; Artifacts is billed per operation over 10,000 a month ($0.15 per 1,000; DOC-CHECK item 5) |
| Zero Trust Free | up to 50 users. **Not in our docs:** I'll check it against Cloudflare's current plan page before stating it. |

## 7. Planned, unverified or not built

These go on "Coming later", or carry a mark where they're mentioned:

| Item | Status | Source |
|---|---|---|
| Scheduled (unattended) meeting filing | **Not built** (S9). There's no separate connector address and no allow-list. Filing a meeting by asking your AI works today (`get_guide('meeting')`). | PLAN, spec 5 |
| Nightly backup to R2 | Planned; required before a second install | spec 10, PLAN B1 |
| Google Drive adapter | Planned next | spec 2, PLAN |
| One-click update | Not built; needs a decision | D67 |
| Hosted installer | Built, not deployed; needs approval | D62 |
| Plan detection (Workers Paid) | A guess, unverified | D64 |
| Install in under 20 minutes | Unproven | D69 |
| ChatGPT, Claude desktop, Claude phone | Untested | D27 |
| Artifacts storage | Beta | spec 5 |
| Push killed midway is all-or-nothing | Proven only on the local simulator | D34 |
| Editing properties other than title and description | Not built | UI-SPEC 0 |
| raw/ in the tree | Not built | UI-SPEC 0 |
| Rename or move pages, delete folders, a diff view, comments, co-editing | Not built | UI-SPEC 10, spec 7 |
| Signing out of Access's 24-hour session | Open | D45 |
| Remembered consent for AI apps | Not built | D15 |
| Renaming a bundle or editing its description | Not built | (found in the code) |

## 8. Where docs and code disagree

The guide will follow the code. Each item needs your eye.

1. **Admins and content (your rule versus the app's wording).**
   - Admin → People says "Being an admin doesn't let you read bundles."
   - Create bundle says "As an install admin you can't read a bundle unless you give yourself a role."
   - `docs/user-guide/personal-bundles-and-privacy.md` line 19 says install admins can't see a personal bundle.
   - The code lets install admins give themselves a role on any bundle, visibly. The guide will say that. Should the app's wording change too?
2. **"Backup" wording.**
   - `personal-bundles-and-privacy.md` line 25 calls Download everything "The company's backup download".
   - `installing.md` links to "the backup guide".
   - The guide will say "download" or "your copy". The old pages need the same fix.
3. **Spec 3 and 4 list scheduled meeting filing as in scope, and spec 5 describes scheduled connections.** None of it is built. The guide puts it in Coming later.
4. **`installing.md` describes an installer at an address "Parallel79 gives you".** No installer is hosted (D62), and "about fifteen minutes" is unproven (D69). What should the install page say until it is? Options:
   - mark it "not available yet";
   - document the wrangler deploy plus `/setup` path for a technical installer.
5. **Updates:** the install guide makes updating look like a short flow. It needs a token every time and isn't one click (D67).
6. **UI-SPEC 2.2** names the panel buttons "New page" and "New folder". The visible labels are **Page** and **Folder**, and there's a third, **Bundle** (D74, not in UI-SPEC).
7. **UI-SPEC 2.6** says the no-JavaScript phone menu is a `<details>`. The code uses a CSS drawer (D71).
8. **The New page form** lets a description run to 300 characters; core refuses over 200. The person only finds out when they press Create.
9. **Spec 8's tool table** has 7 tools; the server has 9 (`ping` and `whoami` too).
10. **`get_guide('conventions')`** (for stage 3):
    - It describes roles as "viewer reads; contributor also saves and undoes", leaving out admin.
    - It says "Never delete a page, except in an undo", but contributors can delete pages on the web, and `save` accepts deletes.
    - These are rules for the AI, so they're not wrong, but the guide and get_guide must not contradict each other.
11. **Spec 5 says install admins have "no access to bundle content by default".** It's true as a default, but your rule is not to present it as "can't see". The guide will say "not by default; they can give themselves access, and it's recorded".
12. **Cost:** the "about US$5/month" figure covers Workers Paid. Artifacts operations over 10,000 a month cost extra. I'll say so.

---

## 9. Proposed outline

Each page has a stable file name (its slug). Task pages use the five-part template. Troubleshooting entries use the exact message as the heading, so agents can link to `#<message-slug>`.

### Start here
- `index.md`: what 10x Wiki is, who it's for, and a map of the guide.
- `start-here/what-it-costs.md`: Workers Paid (about US$5/month), Artifacts operations over the included amount, and the Zero Trust Free user limit (to verify).
- `start-here/before-you-begin.md`: what you need. Separate lists for an installer, an admin and a member.

### Concepts
- `concepts.md`: one page with a stable heading for each idea:
  - install, bundle, personal bundle, page, source (raw/), generated pages (index and log);
  - member, install roles, bundle roles;
  - change, history, undo, stale save, trigger (AI, Web or Scheduled).

### Install and set up (install admin)
- `install/install-10x-wiki.md`: the installer. Marked **not available yet** until D62 is decided.
- `install/set-up-sign-in.md`: `/setup` on an install deployed some other way.
- `install/invite-your-first-members.md`
- `install/check-health.md`: Admin → Health and the deeper check.
- `install/repair-sign-in.md`
- `install/update-10x-wiki.md`: marked as needing a token every time; not one click.

### Connect your AI (everyone)
- `connect/claude.md`: Claude on the web (verified), desktop and phone (marked untested).
- `connect/chatgpt.md`: marked untested.
- `connect/other-mcp-clients.md`: the address, OAuth, the consent page and the code.
- `connect/reconnect.md`: after 30 days, after an update, or after you were removed.

### Use the web app
- `web/sign-in-and-out.md`
- `web/find-your-way-around.md`: the header, both panels, the theme and the phone layout.
- `web/browse-bundles-and-pages.md`
- `web/search.md`
- `web/read-a-page.md`: properties, sources and the leaving step.
- `web/edit-a-page.md`: edit in place, save and the save states.
- `web/create-a-page-or-folder.md`
- `web/delete-a-page.md`
- `web/see-history.md`
- `web/undo-a-change.md`
- `web/remove-a-source.md` (bundle admins)
- `web/use-it-on-your-phone.md`
- `web/keyboard-shortcuts.md`

### Use it from your AI
- `ai/what-to-ask.md`: an overview, and how the AI uses `get_guide`.
- `ai/check-the-connection.md`: `ping`, `whoami`.
- `ai/find-your-bundles.md`: `list_bundles`.
- `ai/ask-a-question.md`: `search`, `read`, and `get_guide('query')`.
- `ai/save-from-a-conversation.md`: `save`, and `get_guide('save')`.
- `ai/add-a-source.md`: `get_guide('sync')`, with `source_id`.
- `ai/see-what-changed.md`: `changes`.
- `ai/undo-with-your-ai.md`: `undo`.

### Bundles and members
- `members/create-a-bundle.md`
- `members/invite-someone.md`
- `members/add-someone-to-a-bundle.md`
- `members/change-a-role.md` (bundle roles and install roles)
- `members/remove-someone-from-a-bundle.md`
- `members/remove-someone-from-10x-wiki.md`
- `members/personal-bundles.md`: replaces `user-guide/personal-bundles-and-privacy.md`.
- `members/read-the-audit-log.md`

### Meetings
- `meetings/file-a-meeting.md`: ask your AI with a transcript (works today).
- Scheduled filing goes in Coming later.

### Download and restore
- `export/download-everything.md`: how often, and where to keep it. The customer owns it; Artifacts is beta.
- `export/clone-a-bundle.md`
- `export/restore-a-bundle.md`

### Troubleshooting (one page per area; each heading is the exact message)
- `troubleshooting/signing-in.md`
- `troubleshooting/connecting-your-ai.md`
- `troubleshooting/reading-and-access.md`
- `troubleshooting/saving-and-editing.md`: the save bar, core refusals and page-format problems.
- `troubleshooting/undo.md`
- `troubleshooting/members-and-bundles.md`
- `troubleshooting/download-and-restore.md`
- `troubleshooting/setup-install-and-health.md`

### Reference
- `security-and-privacy.md`: where data lives, who sees what (including install admins giving themselves access, recorded), what the AI provider sees, the shared-computer caveat, and what's logged.
- `limits.md`: section 6, plus what it doesn't do.
- `faq.md`
- `glossary.md`
- `coming-later.md`: section 7.

### Stage 3 files
`llms.txt`, `llms-full.txt` and `for-agents.md`.

**About 60 pages.**

## 10. Questions before stage 2

1. **Branch:** the guide describes the code on `shahed-p79/ui-build`, which also has uncommitted D74 work, possibly from another session. Should `docs/guide/` go on that branch, or here on `build/s7-s8`? I recommend `ui-build`, once D74 is committed.
2. **Install page:** mark the installer "not available yet", or also document the technical wrangler plus `/setup` path (item 8.4)?
3. **App wording:** should I list the app's admin and "backup" wording (items 8.1 and 8.2) as changes for you to approve, or leave the app alone and fix only the docs?
4. **Old pages:** do the three pages in `docs/user-guide/` get replaced by `docs/guide/` and removed, or kept?
