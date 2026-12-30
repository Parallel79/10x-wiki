---
type: reference
title: "10x Wiki: web app layout (draft for review)"
description: "Proposed new layout for the web app: a navigation panel and a content pane, with in-place editing. Presentation layer only."
tags: [project, proposal]
generated:
  by: "claude"
  at: "2026-12-06"
---

# Web app layout: navigation panel and content pane

*Draft for Shahed's review, 6 December 2026. Nothing here is built. No app code was written.*

The pattern is a familiar note-app layout: a navigation panel on the left and the page on the right. We copy the pattern only. The look stays Parallel79's (spec 7), and we use our own icons and words.

## 0. Read this first: where the request goes past "presentation only"

Three parts of the request can't be done exactly as asked without changing core or interfaces. Each one has a proposal that stays inside the constraint, and a follow-up that would need your decision.

| Asked for | Why it needs more than the presentation layer | Proposed for this change | Follow-up (your decision, not in this change) |
|---|---|---|---|
| Frontmatter as an **editable** properties block | D47: frontmatter never goes to the browser. Core's `editPage` takes only a title, a description and the text below. It rebuilds the frontmatter from the stored bytes. Editing any other field needs a new core function. | All properties are **shown**. **Title and description are editable**, through the existing `editPage`. The other fields are read-only, each marked with a lock. Round-trip stays exact, because core still owns the bytes. | A core `setProperties` that changes named fields, built the way `setFrontmatterValue` is, with its own tests. Note that `sources`, `origin` and `generated` hold provenance, and the page rules (D33) require them. I'd keep those three read-only even then. |
| raw/ in the tree | Core has no list function for the web. Today raw/ files are reached only through a page's Sources. The tree for memory/ comes from `memory/index.md`, which lists pages only. | raw/ isn't in the tree. Sources are reached from the properties block, as they are today (answer 2). | A read-only `core.listSources(principal, bundle)`, authorised like `read`. |
| Tree state "remembered per user" | Remembering it across devices needs a per-user store on the server. That's an interface and core change. | Remembered **per user, per browser**. It's kept in the browser and cleared on sign-out (section 5). | A preferences store, if you want it to follow you between devices. |

**Branch:** this worktree (`shahed-p79/ui-spec`) branches from `main`, which has only S5. The app that is deployed is `build/s7-s8` (S6 to S8). This spec describes that app, and the build must start from it. The next decision number on that branch is **D71**. The answers below become decisions there once you approve them.

## 1. What the current UI does (nothing here may be lost)

This list comes from `packages/surfaces/web`, `packages/surfaces/web-editor` and `apps/worker` on `build/s7-s8`, and from D38 to D70.

**Frame and session**
- Header: product name, search box (`/search?q=`), and an account menu (`<details>`) that shows the email, an Admin link for install admins, and Sign out (a POST form).
- Footer: the MCP address ("Connect your AI app to …") and the version (S8).
- Sign-in, signing-out (moves on by itself, D185), signed-out (and its "Cloudflare may still remember you" form; neither tells someone who is still signed in that they are signed out), not-a-member ("Sign in with another email") and unconfigured-install (pointing to `/setup`) pages. Sign-in on a second browser keeps the first (D60).
- Banners after a form (`?done=saved|unchanged|created|deleted|removed`). Codes only, never content in the address (D53).
- An update notice for install admins on home and admin pages (D67). A download reminder on home after 7 days without one (D59).

**Read side (works without JavaScript, D40)**
- Home: the bundles you can access, with chips (personal, role) and descriptions. The personal bundle wording follows D37.
- Bundle view `/b/<bundle>`: name, chips, description, tabs (Pages with a count, History, Health, and Members if you manage them), the page list from the index (title, description, folder prefix), "About this bundle" (audience, your role), recent changes (30 days, 5 items, Full log), New page (contributors), and an empty state that suggests what to ask your AI.
- Page view: breadcrumbs, title, description as the lede, details (Sources with raw/ and memory/ links and session dates, Also called, Kind, Filed), the rendered body, the path, and the actions Edit, History (this page) and Delete.
- Source view (raw/): a read-only banner, the text as filed, and Remove source for bundle admins.
- `memory/index.md` redirects to the bundle view. `memory/log.md` renders as a read-only page ("Full log").
- Search: every word must match, up to 50 results, an optional single-bundle filter, and marked words.
- The leaving step `/leave` for outside links (spec 7.1).
- Markdown rendering: markdown-it with raw HTML off, then our allow-list sanitiser. Images are never loaded; a placeholder names them. Relative links open in the app. Unsafe links become plain text (D38).
- Refusal pages: no access (the same page for a bundle that doesn't exist, A4), not allowed (read-only), no such page, busy (locked), storage not answering, and something went wrong.

**Edit side (S6)**
- Edit `/b/<bundle>/edit/<path>`: Title, Description, the ProseMirror editor (toolbar, link panel, locked blocks for tables, raw HTML and anything that wouldn't round-trip), "Kept as they are" (the other frontmatter), "What did you change?" (the history summary), Save (disabled without JavaScript) and Cancel. A `beforeunload` warning.
- Editor keys today: Mod-Z, Shift-Mod-Z or Mod-Y (redo), Mod-B, Mod-I, Mod-K (link), Mod-Enter (line break), and the ProseMirror base keymap.
- Stale save (gate A9): a 409 in plain words. Your text is kept in the editor, their version is shown below, and the buttons read "Save over their version" and "Discard my changes".
- New page `/b/<bundle>/new`: title, description, kind (reference, decision, person, project, meeting, process, note), file name (from the title by default, folders allowed such as `people/ana.md`), and body. A taken file name is refused with your text kept.
- Delete with a confirm step. History (the latest 100 changes, filterable to one page). Undo with a confirm step and a conflict shown in plain words. Remove a source with a confirm step that lists the pages citing it.
- Members tab: add an existing member, change roles, remove, and the sign-in link to copy.
- Health tab `/b/<bundle>/health` (health-check H3, D105): the report for anyone who can read the bundle, grouped by severity, each finding linking to its page; "Fix with your AI" with a prompt to copy; "Check it every week", a prompt for a weekly scheduled task in the person's AI that only reports (H4, D106); when pages count as out of date, which the bundle's admins can change. No fix buttons.

**Admin (install admins)**
- `/admin/people` (invite, install roles, remove), `/admin/bundles` and `/admin/bundles/new`, `/admin/audit` (filters, paging), `/admin/download` (Download everything, last download, clone link), `/admin/restore`, `/admin/health` (the doctor, the deeper check, Repair). The tabs wrap on a phone (D66).

**Security properties that stay exactly as they are**
- CSP (D40): `script-src 'self'`, no inline script or style, `connect-src 'self'`. Every response is `no-store, private`, with the other headers. Asset addresses follow their contents (D55).
- Every POST passes the origin check and the form token (D52), and is form-encoded. Redirect after POST.
- Buttons come from core's one role table (`bundleActions`, D51). Showing a button is never the check.
- No content in logs. Invocation logs stay off.

## 2. Layout

```
Desktop (≥ 1024 px)
┌───────────────────────────────────────────────────────────────────────────┐
│ ☰  10x Wiki                                            [?] [account ▾]   │
├──────────────────────┬────────────────────────────────────────┬──────────┤
│ [ Search…        ]   │ Leadership / people / Ana Ruiz          │ Page  ▾  │
│ [+ Page] [+ Folder]  │                                        │ ──────── │
│                      │ Ana Ruiz                     [Edit] [⋯]│ History  │
│ ▾ My notes  personal │ Head of sales, joined 2025.            │ · edited │
│ ▾ Leadership         │ ┌ Properties ───────────────────────┐  │ · filed  │
│   ▸ decisions        │ │ Kind      Person          🔒      │  │ Undo …   │
│   ▾ people           │ │ Sources   raw/2026-…call.md 🔒    │  │          │
│     • Ana Ruiz   ◀── │ │ Filed     4 Dec 2026, /sync 🔒    │  │ Bundle ▾ │
│     • Sam Lee        │ │ ▸ All properties (6)              │  │ Members  │
│   • Pricing          │ └───────────────────────────────────┘  │ Log      │
│ ▸ Sales              │                                        │ About    │
│                      │ Body text…                             │          │
│ ◀▶ (drag to resize)  │                         Saved · 10:42  │          │
└──────────────────────┴────────────────────────────────────────┴──────────┘
  left panel            content pane                            right panel
  (resizable,           (read, or edit in place)                (collapsible,
   collapsible)                                                   closed by default)

Phone (< 768 px)
┌──────────────────────────┐   ┌──────────────────────────┐
│ ☰  Ana Ruiz        [⋯]   │   │ [ Search…        ]  ✕    │
├──────────────────────────┤   │ [+ Page] [+ Folder]      │
│ Head of sales…           │   │ ▾ Leadership             │
│ ▸ Properties             │   │   ▾ people               │
│ Body text…               │   │     • Ana Ruiz           │
│                          │   │ ▸ Sales                  │
│ [Edit]      Saved 10:42  │   │                          │
└──────────────────────────┘   └──────────────────────────┘
 content full screen            ☰ opens the panel as a drawer
                                ⋯ opens the right panel as a full-screen sheet
```

### 2.1 Shell
- One server-rendered shell around every signed-in page: the header, the left panel, the content pane, and the right panel. Admin pages, search results, confirm steps and history all render **in the content pane**, so the tree stays in view.
- **Every page is still a full server-rendered page at its current address.** The shell script improves it. It doesn't replace it. So reading, links, the leaving step, bookmarks and invite links (`/sign-in?next=/b/<bundle>`) work as now, and reading works without JavaScript.
- Every existing route keeps its address and its behaviour.
- One new route is added (section 4).
- The skip link "Skip to page" comes first.

### 2.2 Left panel
- **Top:** a search box. Typing filters the loaded tree by title, on the device. Enter runs the full search (`/search?q=…`), and the results open in the content pane. If the current page is in a bundle, the search is scoped to it, with a one-click "all bundles" option, using the existing `b` filter.
- **Buttons:** **New page** and **New folder** act on the selected folder, or on the current page's folder. They are shown only when the role table gives `write` on that bundle.
- **Tree:**
  - Top level: every bundle from `listBundles`. The personal bundle comes first, marked "personal". Then the others A to Z.
  - Inside a bundle: folders from the page paths under `memory/` (`memory/people/ana.md` gives folder `people`), and the empty folders kept by a `.keep`, from core's `folders` (D174). Folders come first (A to Z by name), then pages (A to Z by title, from the index).
  - A page shows its title. Its description is the tooltip. A page the index marks "needs fixing" gets a small warning mark.
  - The current page is highlighted, and its folders are open.
- **Expand and collapse:** click the arrow, or use the keys (section 6). Bundles and folders keep their open state (section 5).
- **Resizable:** drag the edge (from 200 to 480 px; double-click resets to 280 px), or use Shift+arrow keys on the focused edge. **Collapsible:** a button or Mod-\ hides it entirely, and the content pane takes the width.
- **New folder (D174):** asks for a name (lower-case letters, digits and hyphens: core's own file-name rule, checked again by core) and saves the folder at once, through core's `createFolder`: one change that adds the folder's empty `memory/<folder>/.keep` (git keeps no empty folders). The script posts it, reloads the level it went into, chooses the new folder and says "Folder *name* added." A refusal (a folder that's there, a bad name) shows under the field. The folder stays, empty or not, until its change is undone. History, the log and the Undo step name it "Folder *name*", never its `.keep`.
- **Skills** is highlighted on every skills page, as the current page is in the tree (D182).
- **Not in the tree:** `memory/index.md`, `memory/log.md` (answer 1), raw/ (answer 2) and a folder's `.keep`, whose address answers as a page that isn't there (D174).

### 2.3 Content pane
- **Reading (default):** the same server rendering as today: sanitised Markdown, image placeholders, the leaving step, and headings from h2.
  - Above the body is the **properties block** (section 3), with the title as h1 and the description as the lede.
  - The path is shown small at the bottom, as now.
- **Edit in place:** Edit (or `e`) turns the same area into the editor. It doesn't open a separate page.
  - The title and description become inputs where they stand. The body becomes the ProseMirror editor, with the toolbar sticky at the top of the pane.
  - The properties block stays visible. Its locked rows stay locked.
  - "What did you change?" sits in the save bar, collapsed to one line and optional.
  - **Done** (or Esc) goes back to reading. If there are unsaved changes, it asks first, in the page itself, not in a browser dialog.
  - Why not always editable: in read mode, links work and pass through the leaving step, and nobody changes an AI-written page by mistake. An editor surface can't safely make links clickable.
  - The URL `/b/<bundle>/edit/<path>` still works. It opens the page already in edit mode, so old links and the no-script case behave the same.
- **The editor and its byte guarantees are unchanged.** It is the same ProseMirror build, schema, `source.ts` load and save, and locked blocks (D46, D47). Only where it mounts changes.

### 2.4 Save states
Saves stay explicit: Mod-S or the Save button. There is **no autosave**, because every save is a commit, a history entry and a billed operation.

The save bar sits at the bottom of the pane: sticky on desktop, and above the keyboard on a phone. It always shows one of these states:

| State | Shown as | Your text |
|---|---|---|
| Saved | "Saved · 10:42", and for a no-op "No changes to save" | — |
| Unsaved | "Unsaved changes", with a dot on the page in the tree and in the tab title | In the editor |
| Saving | "Saving…", with the button disabled | In the editor |
| Refused: stale (A9) | "Not saved. *Sam*'s AI changed this page at 10:40." Their version opens in the right panel, rendered. Buttons: **Save over theirs**, **Discard mine**. | Kept, unchanged |
| Refused: no access / read-only | "Not saved. You can't change pages in *Leadership* any more." Button: **Copy my text** (to the clipboard as Markdown). Edit mode stays open, read-only. | Kept |
| Refused: bad format | The core message as it is (for example "Give the page a title."), next to the field | Kept |
| Busy (locked) / storage not answering | "Not saved. Someone else is saving to this bundle right now." **Try again** | Kept |
| Session ended | "Not saved. You've been signed out." **Sign in** opens in a new tab. Coming back, **Try again** sends the same text. | Kept |

- **How:** the shell script posts the same form to the same route, `POST /b/<bundle>/edit/<path>`, with the same fields (`csrf`, `base`, `title`, `description`, `body_json`, `summary`), form-encoded, through `fetch` (allowed by `connect-src 'self'`). The host's origin check and form token apply unchanged. With `Accept: application/json`, the surface answers a short result (`{state, revision, at, by, trigger, theirsHtml}`) instead of a redirect. `theirsHtml` is the existing sanitised render. Without that header, the route behaves exactly as today. This keeps the A9 test's path intact.
- **After a save,** the base revision in the page becomes the new revision. A second save doesn't go stale against yourself.
- **Your text lives only in the open tab.** We don't copy drafts to `localStorage`: page content is confidential (7.1), and browser storage outlives sign-out on a shared computer. The `beforeunload` warning stays. In-app navigation (tree clicks) with unsaved changes first asks **Save / Discard / Keep editing**, in the page.

### 2.5 Right panel
Closed by default on desktop (a toggle in the header, or Mod-Shift-\). On a phone it is a full-screen sheet behind the ⋯ button. It has two sections, each built from the same core calls and the same role table as the pages it replaces.

- **Page:**
  - This page's history: the latest 10 changes, then **Full history**, which opens the history view in the content pane.
  - **Undo** on each change, for contributors. The existing confirm step and conflict message are kept.
  - **Delete page**, for contributors, with the existing confirm step.
  - The path, and "Copy link".
  - After a stale save, their version.
- **Bundle:**
  - About (audience, your role) and recent changes.
  - **Log**: `memory/log.md`, read-only (answer 1).
  - **Members**, for those who manage members: the existing members view in the content pane.
  - **New page**.
  - For a raw/ source: **Remove source** (bundle admins, existing confirm).
- **Install (account menu, unchanged):** Admin, which holds People, Bundles, Audit, Download everything with the clone link and restore, and Health. These open in the content pane with their existing tabs.

Undo, members and export are therefore never in the main reading view.

### 2.6 Phone (< 768 px)
- The left panel becomes a **drawer** from the left (☰). It covers the content with a scrim. It closes on choosing a page, on Esc, on tapping the scrim, or on a swipe left. Focus is trapped while it's open and returns to ☰ when it closes.
- The content pane is full screen. The properties block starts collapsed ("Properties ▸"). The editor toolbar wraps, as now (D54). The save bar sits above the on-screen keyboard.
- The right panel is a full-screen sheet (⋯).
- Without JavaScript, ☰ is a `<details>` that shows the tree inline above the page. It's clumsy but it works.
- Tablet (768 to 1023 px): the left panel docks as on desktop but starts collapsed. The right panel is an overlay.

### 2.7 The user guide (D162)
- `/docs/` serves the user guide in the same shell, signed in or not. The pages are static files, so nothing in them depends on who is looking.
- **Header:** ☰, the brand (linking to the guide's home), the page title, **Release notes** (not on a phone, nor on that page itself; D195), **Open 10x Wiki** (to `/`), and the theme toggle.
- **Left panel:** the guide's contents, in `llms.txt`'s order (D172). Each `##` group is a collapsible `<details>` that starts open only when it holds the current page. Inside it are the group's own pages, then each `###` section as a small heading with its pages. A group that is only one page of its own name is a line of its own, with nothing to open: **Release notes**, the first line (D195). The current page is highlighted. There's no search, no New buttons and no right panel. The foot says "User guide" and the version.
- **Content pane:** a breadcrumb (User guide / group / section), the page title as h1, a line with the version and a link to the page as markdown, then the page, then **Previous** and **Next** in the menu's order (D172), which leave out a page that is its own line. The footer says which version the guide is for, that it says "memory bank" where the install may use another word, and carries the licence notice.
- **Phone:** the panel is the drawer from 2.6. Without JavaScript, ☰ opens it as in the app.

### 2.8 Help and Learn more (D163)
- **Help** in the account menu, after **Connected apps**, opens the guide's home (`/docs/`, 2.7). The shortcuts list (`?`) ends with a link to the guide.
- **Learn more** sits at the right of a screen's title row, or in its page actions, and opens the guide page about that screen. The screens: Connected apps and changing what an app may reach; a memory bank's History, Members and Health; Admin → People, Memory banks, Create, Audit log, Settings, Health, Download, Restore and a clone link; Skills, a skill, Review and a draft's review, the editor and Import. Settings has a second one by "AI apps that may connect".
- A message, banner or confirm step whose fix is in the guide ends with **Learn more** to that page: no access, sign-in failures, not a member, Not saved, Not undone, the Undo confirm step, the Allow page.
- Signed out there's no account menu, so each signed-out page's footer starts with **Help**, to the page about it: sign-in and signed out → Sign in and out; not a member, sign-in failures and "Cloudflare may still remember you" → Troubleshooting: signing in; `/setup` and "not set up yet" → Set up sign-in; an AI app's consent, reach and refusal pages → Troubleshooting: connecting your AI. The sign-in and signed-out cards fill the window, which puts the footer below the fold, so they also end with **Learn more** to the same page as **Help**.
- The targets are one table, `HELP` in `packages/surfaces/web/src/help.ts`. Links stay on the install's own origin, so they need no leaving step.

### 2.9 The skills library (D182)
- Skills has a title row with **New**, a menu (`<details>`) for the skills bank's contributors and admins, then the tabs. `docs/SKILLS-BANK.md` 6.9 says what each shows and to whom.
- **Tools:** the search box, then the filters as links: All, Agents, Skills, and Needs attention for admins. The current one is filled and has `aria-current`.
- **An agent's card** starts open. Its summary has the arrow, the name, an **Agent** chip, the description and a line of facts; **Open** sits beside the summary, not in it, so it is a link of its own. Under it, one row for each skill: name, description, version, and uses for admins.
- **Descriptions** are cut by CSS to one line on a wide pane and two on a narrow one. The whole text is in the page.
- **Without the script** all of it works. With it, a menu closes on Esc, a click outside, or when focus leaves it, as the account menu does.
- Every control is at least 44px high, and nothing scrolls sideways at 390px.

### 2.10 A skill's or agent's page (D184)
- **Title row:** the name, a chip such as "Skill · v2", "Draft open" for those who may write drafts, then Learn more, **Edit** (or **Open its draft**), and a **⋯** menu with Roll back and Retire for admins. Each of those opens its confirm step in the page. If the skill changed since, nothing happens: a warning above the tabs says so, or Activity does if the skill is no longer published (D190).
- **Tabs:** Instructions and Versions with its number, as links.
- **Instructions** has three columns on a wide window: the files, the one shown, the facts. The facts move below the text at 900px, and all three stack at 720px, files first. The current file is marked and has `aria-current`.
- The main file is rendered, with "exactly as approved" folded under it. Other files show as coloured text.

### 2.11 Review and Activity (D186, D187)
- The Skills tabs are Library, Review with the number of open drafts, Activity, and Members, as links. `docs/SKILLS-BANK.md` 6.9 says who sees which.
- **Review:** a line that says to approve from the top, then one bordered section for each agent, and one for the skills on their own. Its header has the name, a chip (New agent, Agent change or Agent) and "2 of 4 skills published". Rows are an ordered list, numbered through the whole page.
- **A row** has the number and name, the state in words, and **Review**, whose accessible name includes the skill's. "Waits for" and "Needs" come first, in the warning colour. A waiting agent's button is muted, and still works.
- **Activity:** sections with headings, one under the other: Needs attention, Out of use when something is, and History. Contributors see History only.
- **Out of use (D187):** a row for each, with the name, "Draft open" if so, then "Skill · retired by sam · " and when, and **Bring back** on the right, whose accessible name includes the skill's. The confirm step opens above the sections.
- At 390px a Review row's name, state and button stack. An Out of use row keeps its button beside the text.

## 3. Properties block

- **Rows:** every top-level frontmatter field, in the file's order, with friendly labels where we have them. These are the labels today's details use: Sources, Also called, Kind, Filed. Fields we don't know show their own key.
  - Values are shown as text, lists as chips, and nested maps as "key: value" lines. Everything is escaped. Nothing is rendered as Markdown or HTML.
  - Sources keep today's links: raw/ to the source view, memory/ to the page by title, and `session:` as "Conversation on <date>".
- **Editable in this change:** title and description only (section 0). They are edited in the page's h1 and lede, where people expect them. In the block they show as "Title" and "Description" with a pencil.
- **Read-only rows** carry a lock and the tooltip "Kept exactly as filed. Ask your AI to change it." (`sources`, `origin` and `generated` would stay locked even if the follow-up is built.)
- **All properties (n):** a disclosure lists every key and value, including ones we hide by default. That covers "show frontmatter" without ever showing YAML.
- **Round-trip:** unchanged from D47. The browser never receives the frontmatter bytes, only the values to display. Core rebuilds the page from storage. The existing tests prove it, and they must still pass unchanged.

## 4. Data and endpoints

- **No change to core, interfaces, adapters or MCP tools.** The surface calls only what it calls today: `listBundles`, `read`, `search`, `changes`, `editPage`, `createPage`, `deletePage`, `undo`, `removeSource`, `citedBy`, the member and admin functions, and `bundleActions`.
- **One new route, read-only:** `GET /b/<bundle>/tree?folder=<path>` returns an HTML fragment of one folder level (answer 3).
  - It reads `memory/index.md` through `core.read`, so core authorises it like any read.
  - A bundle that doesn't exist and one you have no role on get the same answer (A4), tested like every other action route.
  - It sends the usual headers (`no-store, private`) and refuses POST with 405.
  - `tree` joins the action words. Bundle files sit under `memory/` and `raw/`, so it can't clash with a file (D53).
- **One response variant:** the JSON answer of the edit POST (section 2.4). It's the same route, checks and core call.
- **New folder (D174):** `POST /b/<bundle>/folder` with `csrf`, `parent` and `name`, form-encoded, with the usual origin and token checks. With `Accept: application/json` it answers `{state, folder?, message?}`; otherwise it redirects to the bundle. GET is 405. `folder` joins the action words. It calls core's `createFolder`; the tree route and the panel also call `folders`, a read authorised like `read`. With `agentUses`, a read for the skills library (D182), these are the only core functions added for the web app since this layout.
- **Scripts:**
  - A new `shell.js` handles the tree, panels, resizing, drawer, shortcuts and fetch-save. It's built by `scripts/build-assets.mjs`, content-hashed (D55), and covered by the asset build test (no `eval`, no `new Function`, no style injection, no source map).
  - **No new libraries.** `layers.json` is unchanged.
  - Panel width is set through the CSSOM (`element.style.setProperty`), which `style-src 'self'` allows. Markup never carries a `style` attribute.
  - `editor.js` loads only when the role table gives `write` (answer 4).

## 5. Remembered state

- **Kept:** expanded bundles and folders, the left panel's width, and whether each panel is collapsed. Nothing else.
- **Where:** `localStorage`, under a key that includes a per-user value the server puts on the page. That value is a SHA-256 of the principal id, cut short. So two people on one browser don't share state.
- **Folder names are content** (a folder can be called `acquisition-x`). So the stored keys are SHA-256 hashes of `bundle id + folder path`, made with Web Crypto. The open state can be checked against the tree, but a folder's name can't be read back from storage.
- **Cleared on sign-out.** `/signed-out` loads a small script from our origin that removes this app's keys.
- If storage is blocked or empty, everything starts collapsed except the current page's folders. Nothing breaks.

## 6. Keyboard shortcuts

"Mod" means Cmd on a Mac and Ctrl elsewhere. Single keys work only when focus isn't in a text field or the editor.

| Key | Does | Why this key |
|---|---|---|
| Mod-S | Save (in edit mode) | Everyone presses it. Without it, the browser opens "Save page as". |
| `e` | Edit the current page (contributors) | One key, no clash with browser keys. Mod-E is taken by browsers. |
| Esc | Done editing (asks if unsaved), close the drawer, close the right panel or an open dialog | The usual way back |
| `/` | Focus the panel's search | Common in web apps, no browser clash |
| Mod-\ | Show or hide the left panel | Not taken by browsers |
| Mod-Shift-\ | Show or hide the right panel | Pairs with the one above |
| `?` | List these shortcuts | So they can be found |
| Tree: ↑ ↓ ← → Home End Enter, and type-ahead | Move, collapse or expand, open | The WAI-ARIA tree pattern, which screen readers expect |
| Editor keys | Unchanged (section 1) | Already built and tested |

Left out on purpose: Mod-P ("quick open" in some apps, print in browsers), Mod-N and Mod-T (browsers take them), and Mod-K (it's already the editor's link key). Quick open is in the "Not in this change" list.

## 7. Answers to the five questions

**1. Generated pages (`index.md`, `log.md`): hidden from the tree. The log is shown read-only, with a note, in the right panel.**
- The tree *is* the index: the index is how the tree is built, so listing it again is noise. `memory/index.md` keeps redirecting to the bundle view.
- `log.md` is the bundle's activity. It belongs next to History (right panel, Bundle → Log), shown read-only with the note "Written by 10x Wiki after every change." "Full log" links keep working.
- Neither can be edited. Core refuses them (`isPage` excludes them). Putting them among pages invites an Edit that can't work.

**2. raw/: hidden from the tree for now, reached read-only from a page's Sources. Later, a "Show sources" toggle, off by default.**
- Sources are evidence, not reading material. They're often long transcripts, read-only once filed (spec 9), and many per bundle. Shown by default, they'd swamp the pages.
- They're already one click away from every page that cites them, and they open in the existing read-only source view, with Remove source for bundle admins.
- A toggle needs a list of raw/ files. Core doesn't give the web one (section 0), so the toggle waits for that decision.

**3. Large bundles: each bundle loads on demand, one index read, one folder level at a time.**
- On a page load, the server renders the bundle list (one `listBundles`, already made today). It also renders the current bundle's open path: the folders on the way to the current page, plus the folders the remembered state says are open, if the script sends them. That comes from one read of `memory/index.md`, which the current views already make.
- Other bundles arrive collapsed. Opening one or a folder fetches `GET /b/<bundle>/tree?folder=…`. It's one index read for that bundle, but the fragment holds **that level only** (the subfolders, which load the same way, and pages).
- A level with more than 300 items shows the first 300 and "Show 300 more". The fragment takes `after=`.
- Fetched levels are cached in the page's memory only, so nothing reaches storage. They refresh after any save from this tab, and on reload.
- Cost: an index line is about 100 bytes, so 5,000 pages make roughly a 500 KB index. That's one binding read, and only the level being opened goes to the browser. The search filter in the panel works on loaded levels. Enter searches the whole bundle on the server.
- Why not load everything: it would read every bundle's index on every page load, and send pages the person never opens.

**4. Viewer role: the reading view with no editing affordances at all.**
- **Not shown:** Edit, `e`, New page, New folder, Delete, Undo, or the pencil on title and description. The editor script isn't even loaded. All of this follows the role table, as buttons do today, and the server still refuses any POST.
- **Shown:** the role chip "Viewer" next to the bundle name in the tree and on the page, with the tooltip "You can read and search here. Ask a bundle admin to change pages." Properties and History stay visible, read-only.
- Why not a disabled editor: a greyed-out editor looks broken and invites clicking. A clean reading view says plainly what you can do. A contributor's view on the same page differs only by Edit and the save bar.
- The same applies to raw/ sources, and to the index and log, for every role.

**5. Keyboard shortcuts worth having:** Mod-S, `e`, Esc, `/`, Mod-\, Mod-Shift-\, `?`, and the tree keys. Section 6 gives each reason, and what's left out and why.

## 8. Accessibility
- The tree uses `role="tree"`, `treeitem`, `group` and `aria-expanded`, with roving focus. The current page has `aria-current="page"`.
- The panels are landmarks (`nav` "Bundles", `main`, `aside` "Page and bundle"). The drawer is modal while open.
- Save states are announced in a polite live region. A refusal is announced in an assertive one.
- Hit areas are at least 44 px on a phone. Every icon button has a text label. Reduced motion turns off the drawer animation.

## 9. Done when
1. The layout works at 1280, 1024, 768 and 390 px wide. Screenshots at each width are taken with the local screen entry (D54), for: home, a bundle, a page as reader, viewer, contributor and admin, editing, each save state, a stale save, the drawer, the right panel, an admin page, and the no-JavaScript read view.
2. Every item in section 1 is still reachable. A checklist maps each one to where it now lives, and is attached to the PR.
3. The tree:
   - lists every bundle the person can access, and only those;
   - builds folders from paths;
   - loads one level per request;
   - remembers its open state and width after a reload, kept apart per person on one browser and cleared on sign-out;
   - resizes and collapses.
4. New page and New folder create pages through the existing `createPage`. An empty folder never writes anything.
5. Edit in place saves through the existing `editPage` route. All save states in 2.4 are shown, and in every refused state the person's text is still in the editor (tested).
6. The properties block shows every field. Only title and description are editable. Locked rows say why.
7. **Existing tests pass unchanged:** the A9 test, the frontmatter and byte round-trip tests (`web-editor/source.test.ts`, `core/edit.test.ts`, the `web-edit.test.ts` edit test), the A4 refusals, the CSRF attacks (D52), the asset build test and the layer check. New tests cover:
   - the tree route (A4, the same answer for a missing bundle, 405 on POST);
   - the JSON save answer for every state;
   - that a viewer's page doesn't load `editor.js`;
   - that no page carries a `style` attribute or inline script.
8. CSP and headers are unchanged (D40). `layers.json` is unchanged. There is no diff under `packages/core`, `packages/interfaces`, `packages/adapters` or `packages/surfaces/mcp`.
9. The answers in section 7 are recorded as decisions (D71 onwards) in `docs/DECISIONS.md`, as you approve them.
10. It's deployed for your live review (with your go-ahead first).

## 10. Not in this change
- Editing frontmatter fields other than title and description. That needs a core function (section 0).
- raw/ in the tree, and the "Show sources" toggle. They need a core list (section 0).
- Remembering the tree across devices. That needs a server-side preferences store.
- Renaming or moving pages and folders, drag-and-drop in the tree, and deleting folders. These need multi-page changes and link rewriting.
- Quick open (a jump-to-page box), tabs, split panes and graph views.
- Autosave and drafts kept in browser storage.
- A diff view in history (D51 still holds).
- Changes to sign-in, sign-out, setup, the installer or the doctor, beyond rendering in the new shell.
- Any change to core, interfaces, adapters, MCP tools, the write path, the role table or spec 7.1's rules.
- A new visual identity. The Parallel79 style, fonts and stylesheet tokens stay. Only the layout changes.
