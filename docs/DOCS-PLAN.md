# The user guide in the app: plan (stage 0)

*15 December 2026, against `main` at 60750bb (release 0.5.0, D160). Nothing is built yet. Next free decision on `main`: D161.*

Goal: every install serves the guide for its own version as HTML, with an agent version (`llms.txt`, `llms-full.txt`, each page as markdown). The guide is updated with every release, and a CI check enforces it.

## Questions for you

Each one has my recommendation. Stages 1 and 2 can start once you've answered 1 to 3.

1. **Commit the generated HTML, or build it at deploy?** Your requirements say CI fails when "the generated HTML is out of date", which assumes it's committed.
   - I recommend building it at deploy and not committing it, the way `editor.js` is built today (`scripts/build-assets.mjs`). Built HTML can never be out of date, and pull requests don't carry about 80 generated files.
   - `llms-full.txt` stays committed, because agents read it on GitHub too. CI checks that it's up to date.
   - CI also runs the HTML build, so a page that won't build still fails the check.
   - If you'd rather commit the HTML, the check compares a fresh build with the committed copy. Either works.
2. **Public on every install?** I recommend yes, with `X-Robots-Tag: noindex` so search engines don't index installs (see 3.3).
3. **10xwiki.com.** Its source isn't in this repo. Where does it live, and who deploys it? Should `/docs/` there show the newest release only, or keep older versions too? I recommend the newest only, with a link back to each install's own copy.
4. **Obsidian sync.** It's built (spec 8.1), and the plugin is public (0.1.1), but the guide has no page for it. The live week (O7) hasn't happened yet. Should the guide document it now, marked "Not yet verified", or wait until after O7?
5. **Scheduled meeting filing.** The spec and the guide disagree:
   - Spec 4 lists "scheduled meeting filing (through the guides)" as built.
   - The guide says it isn't built (`meetings/file-a-meeting.md`, `coming-later.md#scheduled-filing`).
   - The truth (D106): a scheduled task in the person's AI can file through their own connection, but the server can't tell that task from the person. S9's own address and allow-list aren't built.

   I suggest a page "File meetings on a schedule" that works like the weekly report, says plainly what the server doesn't enforce, and leaves S9 on Coming later. Agree?
6. **Screenshots.** Taking them from `wrangler.screens.jsonc` needs a browser driver. I'd add Playwright as a dev-only dependency: not shipped, outside `layers.json`, and recorded as a decision. Two choices:
   - Is a new dev dependency acceptable?
   - Screenshots on every task page, or only where a button is hard to find? I recommend the second, about 15 screens, each at desktop and phone width.
7. **How strict should the per-PR rule be?** The four checks you listed (section 4) fail the build. A fifth check is possible: fail a pull request that changes the web or MCP surfaces with neither a `docs/guide` change nor a "Docs: none, because …" line in its decision. It will have some false alarms, such as refactors. Hard fail, a warning, or leave it out? I recommend a hard fail, because the escape is one line.

**Assumptions** (say if any is wrong):
- "A release PR (one that changes `VERSION`)" means a change to `VERSION` in `apps/worker/src/version.ts`. There is no separate VERSION file.
- Page paths and anchors don't move. `for-agents.md` promises they're stable, and agents and the README link to them. The by-audience order lives in `llms.txt`, `index.md` and the docs menu, not in folders.
- Static pages say "memory bank", the default word (D75). Each page says once that an install may use another word.

---

## 1. Coverage audit

This covers spec 4 ("Built (0.5.0)") and decisions D119 to D160, plus older decisions whose user-facing effects the guide never caught up with. The guide was written on 6 to 7 December (D1 to D76). Since then, pages have been added or changed with each feature. The gaps are mostly in pages nobody had a reason to reopen.

**Status:** ✅ covered · 🟡 out of date or incomplete · ❌ missing · — nothing for users.

### 1.1 Spec 4, "Built"

| Feature | Guide page | Status | What's wrong |
|---|---|---|---|
| Sign-in | `web/sign-in-and-out.md`, `troubleshooting/signing-in.md` | ✅ | |
| Connections, reach, allowed AI apps (D89) | `connect/*.md`, `web/connected-apps.md`, `members/allow-an-ai-app.md` | ✅ | |
| Changing reach without reconnecting (D139 to D145) | `web/connected-apps.md`, `troubleshooting/connecting-your-ai.md#connection-not-given`, `members/create-a-memory-bank.md` | 🟡 | See 1.3 |
| Finding memory banks | `ai/find-your-memory-banks.md` | 🟡 | Doesn't say a connection's reach can lower the role it shows, or about the Allow link (D129, D145) |
| `brief` (D119, D128, D149) | none | ❌ | No page. Mentioned only in passing (`security-and-privacy.md`, `ai/check-a-memory-bank.md`, `skills/use-a-company-skill.md`). Missing from the table in `ai/what-to-ask.md` |
| Guides (`get_guide`) | `ai/what-to-ask.md#how-your-ai-knows-the-rules` | ✅ | |
| Page search | `web/search.md` | ✅ | |
| Source search, `search_sources` (D124 to D127) | `ai/ask-a-question.md`, `ai/what-to-ask.md`, `limits.md`, `web/search.md` | ✅ | Missing from the glossary ("unreviewed source") |
| Read, save, changes, undo | `ai/*.md`, `web/*.md` | ✅ | |
| Health check, Health tab, weekly report (D102 to D108, D157) | `ai/check-a-memory-bank.md`, `install/check-health.md` | ✅ | Brought up to date by D157 |
| Web app: layout | `web/find-your-way-around.md` | 🟡 | No **Skills** link (bottom of the left panel, D150). No **Connected apps** in the account menu (D89). The footer example says "10x Wiki 0.1.0" |
| Web app: reading Obsidian notes (D90, D94) | `web/read-a-page.md` | 🟡 | Doesn't cover `[[wikilinks]]`, callouts, `![[embeds]]` shown as placeholders, or plain notes without properties |
| Web app: hidden notes and hidden characters (D87, D88) | `web/read-a-page.md` | 🟡 | No **Hidden note** block. No mention that hidden characters in sources are shown |
| Web app: editing plain notes (D90) | `web/edit-a-page.md` | 🟡 | Doesn't say a note without frontmatter is read-only on the web, or that hidden characters are taken out of what you type (D87) |
| Web app: delete a file the checks now refuse (D88) | `web/delete-a-page.md` | 🟡 | Missing |
| Member administration | `members/*.md` | ✅ | |
| Audit log | `members/read-the-audit-log.md` | 🟡 | Last changed 7 December. Missing five lines the app writes: skill published, rolled back and retired (D147), "changed what *app* may reach" (D143), and "changed when pages in *bank* count as out of date" (D105). Its "Good to know" list of what's recorded is short too |
| Install word (D75) | `install/name-your-memory-banks.md` | ✅ | |
| Download everything (D56 to D59) | `export/download-everything.md` | 🟡 | Doesn't say the skills bank is in the zip |
| Restore (D58, D87, D137, D147) | `export/restore-a-memory-bank.md` | 🟡 | **Wrong:** says the log "keeps its old lines". Since D87 a restore starts a new log and keeps the old one as a raw/ file. Missing: the skills bank restores only when the install has none, as drafts, with nothing published |
| Clone link (D86) | `export/clone-a-memory-bank.md` | ✅ | |
| Install from GitHub, `/setup`, the doctor (D113 to D118, D65, D66) | `install/*.md` | ✅ | |
| Updating (D116, D122) | `install/update-10x-wiki.md` | 🟡 | Doesn't say security fixes go to the newest release only (D122). Still leads with the installer, which isn't available |
| Obsidian sync and device sign-in (spec 8.1, D91 to D100) | none | ❌ | No page on connecting a vault, what syncs, device sign-in or rate limits. Mentioned only in `web/connected-apps.md` and `members/create-a-memory-bank.md`. See question 4 |
| Scheduled meeting filing | `meetings/file-a-meeting.md`, `coming-later.md` | 🟡 | Disagrees with spec 4. See question 5 |
| Skills bank (D132 to D152, D155, D156) | `skills/*.md` (10 pages) | ✅ | See 1.2 for gaps outside `skills/` |

### 1.2 Skills bank, D132 to D152

| Decision | What users see | Page | Status |
|---|---|---|---|
| D132 One skills bank, admins approve | The bank, approval | `skills/make-the-skills-bank.md`, `skills/review-and-publish-a-skill.md` | ✅ |
| D133 Every member reads published skills; any admin of the bank approves | Catalog | `skills/browse-skills.md` | ✅ |
| D134 AI proposes drafts with your role | `propose_skill` | `skills/propose-a-skill.md` | ✅ |
| D135 Generic tools never touch the bank | `read` and `save` refuse it | `skills/use-a-company-skill.md` | ✅ (check the wording in the live walk) |
| D136, D149 Instructions name `get_skill`; three tools; brief line | `list_skills`, `get_skill` | `skills/use-a-company-skill.md`, `ai/what-to-ask.md` | ✅ |
| D137, D147 Restored bank comes back as drafts | Restore | `export/restore-a-memory-bank.md` | 🟡 missing |
| D138 Picking | When the AI uses a skill | `skills/use-a-company-skill.md` | ✅ |
| D146 Settings names the bank | Admin → Bundles label, Health | `skills/make-the-skills-bank.md` | ✅ |
| D147 Versions, rollback, audit | Roll back, Retire, audit lines | `skills/roll-back-or-retire-a-skill.md` ✅; `members/read-the-audit-log.md` 🟡 | 🟡 |
| D148 Warnings, overlap, usage | Review, health | `skills/review-and-publish-a-skill.md`, `skills/check-skills-health.md` | ✅ (`check-skills-health.md` has no "If it didn't work" section) |
| D150 Skills screens, fields editor | Skills screens | `skills/browse-skills.md`, `skills/write-a-skill-in-the-web.md` | ✅; layout page 🟡 (1.1) |
| D151 Agents | `get_agent` | `skills/company-agents.md` | ✅ |
| D152 Import a pack | Skills → Drafts → Import | `skills/import-a-skill-pack.md` | ✅ |
| D156 Read-only tick on connect and Change | Connect page | `connect/claude.md`, `connect/chatgpt.md`, `web/connected-apps.md` | ✅ |
| Size and name limits (SKILLS-BANK 6.2: 32 KB `SKILL.md`, 64 KB a file, 256 KB a skill, 20 files, 64-character name, 1,024-character description) | Refusals | `limits.md` | ❌ |
| Skills bank in the reference pages | | `glossary.md`, `concepts.md`, `security-and-privacy.md` | ❌ No entry for skill, skills bank, agent, draft or publish. `security-and-privacy.md` doesn't say approval is the one exception, or who reads skills |

The skills pages were written with the code (SK4 to SK7). They haven't been walked on a live install: manual checks 18 to 21 are open.

### 1.3 Reach without reconnecting: D139 to D145, D153

| Decision | Page | Status |
|---|---|---|
| D139 Reach applies on the next request | `web/connected-apps.md#change-what-it-may-reach` | ✅ |
| D140 Three ways to widen: Change, Allow page, New memory bank | `web/connected-apps.md`, `troubleshooting/connecting-your-ai.md`, `members/create-a-memory-bank.md` | ✅ The Allow page is one paragraph inside `connected-apps.md`. One task per page says it should have its own page (section 2) |
| D141 New memory bank ticks your AI apps | `members/create-a-memory-bank.md` | ✅ |
| D142 Install admins can't change someone's reach | `web/connected-apps.md` | ✅ |
| D143 Reach changes in the audit log | `members/read-the-audit-log.md` | ❌ |
| D144 No "every bank I can change, including later ones" | `web/connected-apps.md` (implied) | ✅ |
| D145 The AI's refusals carry the Allow link | `troubleshooting/connecting-your-ai.md`, `connect/claude.md` | ✅; `ai/find-your-memory-banks.md` 🟡 |
| D153 Release 0.4.1 | | — |
| Reach in the reference pages | `glossary.md`, `concepts.md` | ❌ No "connection" or "reach" entry |

### 1.4 Other decisions, D119 to D160

| Decision | Page | Status |
|---|---|---|
| D119 `brief` | none | ❌ (1.1) |
| D120, D123, D131, D153, D160 Releases | none | ❌ No "What's new" page (section 2) |
| D121 README | — | — |
| D122 Security fixes to the newest release only | `install/update-10x-wiki.md` | ❌ |
| D124 to D127 Source search | `ai/ask-a-question.md` and others | ✅ |
| D128 Read counts | `security-and-privacy.md` | ✅; the brief page ❌ |
| D129 Why an AI app may only read | `connect/claude.md`, `troubleshooting/connecting-your-ai.md` | ✅; `ai/find-your-memory-banks.md` 🟡 |
| D130, D158, D159 Dev only | — | — |
| D154 Artifacts no longer called beta | `for-agents.md` rule 7 still names "**beta**" marks | 🟡 small |
| D157 Health-check guide | | ✅ |

### 1.5 Other gaps found on the way

- `limits.md`:
  - missing the MCP request body limit of 4 MiB (D86);
  - missing `health_check`'s 200 findings and the brief's size;
  - missing Obsidian's 100 notes per request and rate limits (D93);
  - missing the skills sizes (1.2).
- `coming-later.md`:
  - "A hosted installer: Today, Parallel79 installs 10x Wiki, or a developer deploys it" has been wrong since D118;
  - missing source search in the web app (D127), editing plain notes on the web (D90), a Git install learning that a newer version exists (D116), agents that run on their own (D151), and attachments in Obsidian sync.
- `security-and-privacy.md`: no skills bank, no reach.
- `faq.md`: nothing on skills or reach.
- `install-with-your-agent.md` and `apps/cli/src/main.ts` point agents at the guide on GitHub's `main` branch, which can be ahead of the release they install. Point them at `stable`, or at the install's `/llms.txt` once it's served.
- `docs/guide/VERIFICATION.md` and `STAGE1-INVENTORY.md` are working notes. The build skips them with an all-capitals name rule. Move them to `docs/testing/guide/`.
- `docs/user-guide/` (4 pages, 7 images): what to keep is in section 5, stage 6.

---

## 2. Audiences and table of contents

Four groups of readers, plus reference pages for everyone. A page appears in one group, in the menu and in `llms.txt`. Paths don't change. **New** marks a page to write.

**Everyone: start here**
- What 10x Wiki is (`index.md`) · Concepts · **New:** What's new in *version* (`whats-new.md`)

**Members: using it with your AI app**
- Connect: Claude · ChatGPT · Other AI apps · Reconnect · **New:** Obsidian (`connect/obsidian.md`, question 4)
- Your connections: Connected apps · **New:** Change what an app may reach (`web/change-what-an-app-may-reach.md`) · **New:** Let an app change a memory bank, the Allow page (`web/allow-an-app.md`)
- Work through your AI: What to ask · **New:** Start a conversation, the brief (`ai/start-a-conversation.md`) · Check the connection · Find your memory banks · Ask a question · Save from a conversation · Add a source · File a meeting · **New:** File meetings on a schedule (question 5) · See what changed · Undo with your AI · Check a memory bank
- Company skills: Use a company skill · Company agents · Propose a skill with your AI

**Members: using the web app**
- Sign in and out · Find your way around · Browse · Search · Read a page · Edit a page · Create a page or folder · Delete a page · See history · Undo a change · Use it on your phone · Keyboard shortcuts
- Skills: Browse the company's skills · Write a skill in the web app

**Memory bank admins** (including admins of the skills bank)
- Add someone to a memory bank · Change a role · Remove someone from a memory bank · Remove a source · Check a memory bank's Health tab and when pages count as out of date (anchor in `ai/check-a-memory-bank.md`)
- Skills bank: Review and publish a skill · Roll back or retire a skill · Import a skill pack · Check the skills bank's health

**Install admins**
- Before installing: What it costs · Before you begin
- Install: Install from GitHub · Install 10x Wiki (other ways) · Set up sign-in · Invite your first members · Brand the sign-in page
- Run: Check health · Repair sign-in · Update 10x Wiki
- People and memory banks: Invite someone · Remove someone from 10x Wiki · Create a memory bank · Make the skills bank · Personal memory banks · Name your memory banks · Allow an AI app · Read the audit log
- Copies: Download everything · Clone a memory bank · Restore a memory bank

**Agents**
- How to guide a person (`for-agents.md`) · Install with your agent · **New:** Tools reference (`ai/tools.md`): each MCP tool, what it needs and its refusal codes, from spec 8 · `llms.txt` · `llms-full.txt`

**Reference** (everyone)
- Troubleshooting by exact message (9 pages; **New:** an Obsidian section if question 4 says yes) · Security and privacy · Limits · FAQ · Glossary · Coming later

---

## 3. Architecture

### 3.1 Build time or request time

| | **A. Built to static files (recommended)** | B. Rendered by the web surface on each request |
|---|---|---|
| Cost | Asset requests are free and never run the Worker (Cloudflare docs, checked 15 December) | One Worker request and a render per page view |
| Exposes install data? | Can't: the files contain no install data, and the Worker isn't involved | Only as safe as the route's code |
| Signed out (install, sign-in help) | Works as it is | Needs a public path through the Worker |
| Install's word (D75) | Default "memory bank" only | Could use `fillHtml` with the install's word |
| Renderer | markdown-it with `html: false`, the same as pages, at build time. Guide links and our own images are allowed. No "you are leaving" step for links to cloudflare.com or GitHub | The page renderer would block the guide's images and add the leaving step to every external link. It would need a second mode anyway |
| Shell | The app's CSS and `shell.js` (theme, menu). No account menu, because the page doesn't know who you are | The full signed-in shell |
| Version | Stamped at build from `VERSION`, the same number as the footer | Same |

Option A fits the requirements better: no install data by construction, free to serve, and readable before sign-in. The only cost is the install's word. Static pages say "memory bank" and note once that an install may call it something else. The in-app links (3.6) take people to the right page whatever the word.

**How A works:**
- A build script, `scripts/build-guide.mjs`, replaces `build-guide-llms.mjs`. It reads `docs/guide/` and `llms.txt` and writes into `apps/worker/public/`:
  - `docs/<path>.html`, one per page;
  - `docs/<path>.md`, the page with a version line added at the top;
  - `docs/images/…`;
  - `llms.txt` and `llms-full.txt`, at the root and under `docs/`.
- It runs in `npm run build` and in wrangler's `build.command`, next to `build-assets.mjs`.
- Each HTML page:
  - uses `/assets/app.css`, `/assets/shell.css` and `/assets/shell.js`;
  - has the docs menu (section 2) in the left panel and the page in the middle, on the same grid as the app, phone width included;
  - says at the top "10x Wiki *0.5.0* user guide", with links to **Open 10x Wiki** (`/`) and **Markdown** (the `.md` copy);
  - has no inline script or style.
- `markdown-it` is already a workspace dependency. A build script in `scripts/` sits outside the layers, so `layers.json` doesn't change.

### 3.2 Routes

Wrangler's default `auto-trailing-slash` handling serves `x.html` at `/x` and `folder/index.html` at `/folder/` (Cloudflare docs).

| Route | Serves |
|---|---|
| `/docs/` | the guide's home (`index.md`) |
| `/docs/web/edit-a-page` | a page as HTML |
| `/docs/web/edit-a-page.md` | the same page as markdown |
| `/docs/llms.txt`, `/docs/llms-full.txt` | the index and the whole guide, with links pointing under `/docs/` |
| `/llms.txt`, `/llms-full.txt` | the same files at the root, where llmstxt.org says to look |

- None of these paths is used by the app today (`isWebPath`, `worker.ts`).
- Guide pages link to each other as `.md` in the repo. The HTML build rewrites those links to the extensionless HTML route. The `.md` copies keep `.md`.
- Headers come from `apps/worker/public/_headers`, because `_headers` applies to assets and not to Worker responses. The rules for `/docs/*`, `/llms.txt` and `/llms-full.txt` are:
  - the web app's CSP exactly (`respond.ts` `CSP`);
  - `nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`;
  - `X-Robots-Tag: noindex`;
  - `Cache-Control: public, max-age=300`, since there's no content;
  - `text/markdown; charset=utf-8` for `.md` files. Cloudflare's docs don't say what type it gives `.md`, so stage 2 checks this.
- A test reads `_headers` and asserts that the CSP string is the same as `respond.ts`'s.

### 3.3 Public or signed-in

Recommendation: **public on every install** (question 2).
- People who aren't signed in need the install and sign-in pages, and agents need the rest.
- The guide holds no customer content. The version it shows is already public at `/.well-known/10xwiki-source` (AGPL source offer).
- `noindex` keeps search engines from listing install hostnames. 10xwiki.com is the copy meant to be found.
- Signed-in only would need `run_worker_first` for `/docs/*`. That makes every page view a billed Worker request, and still leaves the sign-in help unreachable.

### 3.4 10xwiki.com

Spec 3 already calls 10xwiki.com "the front door (docs, updates)". Recommendation (question 3):
- The release step attaches `10x-wiki-docs-<version>.zip` to the GitHub release. It's the same files the Worker serves, built at the release commit.
- 10xwiki.com/docs/ serves the newest release's zip. Its pages carry `<link rel="canonical">` there. Install copies don't, and stay `noindex`.
- How it gets there depends on where the site lives.
- After that, the README's "Docs" link points at 10xwiki.com/docs/ instead of GitHub.

### 3.5 How an AI connected over MCP finds the docs

| Option | Cost | Verdict |
|---|---|---|
| A line in the server instructions | The instructions are about 1,440 characters with "memory bank". A test holds them under 1,500 at the 30-character word (SKT25), which leaves no room for a line with a full URL | No |
| **A `get_guide` topic, `help` (recommended)** | One more value in the input enum (an input schema, not an output schema, so D76 isn't touched) and a few words in the tool's description, which isn't in the instructions' budget | Yes |
| Neither | Agents can't reach the guide from inside a chat, because Claude on the web won't fetch an install's URL unprompted | No |

- `get_guide("help")` returns `llms.txt` with this install's absolute URLs, plus one line: "This is the guide for helping a person with the app. When you work in a memory bank, the other topics come first."
- A later option, only if needed: an optional `page` input that returns one page's markdown.
- The guide text reaches the MCP surface from the host, the way the source link and terms do. Core doesn't hold the user guide.
- This is a tool contract change: a spec 8 change, and a minor version.

### 3.6 Links in the app

- **Help** in the account menu, next to **Connected apps**, opening `/docs/`.
  - The header's `?` button stays as the keyboard shortcuts. Its dialog gains a "Help" link.
- On the signed-out pages (sign-in, not a member, `/setup`, consent), a **Help** link in the footer, opening the right page: sign-in help, set up sign-in, or connecting your AI.
- **Learn more** links from about 15 screens:
  - Connected apps, the Allow page, the Health tab, Admin → Health, Download, Restore, Settings, Members, Skills, the review, Import;
  - plus messages whose fix is on a troubleshooting page.
- The targets live in one table in the web surface: `HELP.connectedApps = "web/connected-apps"`. The docs check fails if any target or anchor doesn't exist.
- On help pages, links back into the app use plain paths (`/account/connections`). They work on any install and skip any install data.

### 3.7 Screenshots

- **Source.** The real app under `wrangler.screens.jsonc`: the real Worker with the fake sign-in, seeded with `/__dev/seed` and `/__dev/skills`. Only example.com people and sample pages appear. These are screenshots, not mock-ups (D121).
- **How.**
  - `scripts/screens.mjs` (Playwright, question 6) starts `wrangler dev -c wrangler.screens.jsonc` and seeds it.
  - It takes each screen listed in `docs/guide/images/screens.json` (name, URL, who's signed in, any clicks, phone and/or desktop) at 1280 and 390 px wide, light theme.
  - It writes `docs/guide/images/<name>-desktop.png` and `-phone.png`.
- **Kept current:**
  - the RELEASING step reruns `npm run screens`, and the release PR carries any changed images;
  - the docs check fails if an image in `screens.json` isn't used by a page, or a page uses an image that doesn't exist;
  - every image needs alt text;
  - REUSE coverage for the images goes in `REUSE.toml`, because `reuse lint` runs in CI.
- **Not in CI.** CI doesn't take screenshots: wrangler dev and a browser in CI is slow and flaky. If you want, a later check could warn when a screen's source file changed after its image did.

---

## 4. The release rule and how it's enforced

**Text, added to `CLAUDE.md`** (`AGENTS.md` is a symlink to it) **and `docs/RELEASING.md`:**

> **Keep the guide current.** `docs/guide/` describes what people and AIs see and do in this version.
> - A pull request that changes what a person or an AI sees or does updates the guide pages it makes untrue, in the same pull request. New tools, screens, settings, refusals and limits count.
> - Every release decision has a "Docs:" line listing the guide pages changed since the last release, or "Docs: none, because …".
> - `node scripts/check-docs.mjs main` runs the same check CI runs.

**RELEASING.md, a new step before "Version":** read the decisions since the last tag against the guide, and fix what's stale in the release PR. Also rerun `npm run screens` (3.7) and update `whats-new.md`.

**`scripts/check-docs.mjs`**, a new CI job next to `spec`. Like the spec job, it needs git history, but it also needs `npm ci` for markdown-it. It fails when:
1. `llms-full.txt` differs from a fresh build, or the HTML build fails (or, if you choose to commit HTML, a fresh build differs from the committed copy).
2. A page in `docs/guide/` isn't in `llms.txt`, or `llms.txt` lists a page that doesn't exist.
3. A link inside the guide is broken: a page, an `#anchor` (`<a id>` or a heading), or an image. The same goes for the in-app Learn more targets (3.6). It also fails on a remote image, or an image without alt text.
4. A PR changes `VERSION` in `apps/worker/src/version.ts` and none of its new decisions has a `Docs:` line. The check also compares that line with `git diff --name-only v<previous>..HEAD -- docs/guide`:
   - it fails if the line leaves out a page that changed;
   - it fails if the line says "none" when pages changed.
5. Optional (question 7): the PR changes `packages/surfaces/**`, core's message or guide text, or `apps/worker/src/**` (tests excluded), changes nothing in `docs/guide/`, and none of its new decisions says "Docs: none, because …".

Tests for the check go in `scripts/test/`, as for `check-spec.mjs`: a case for each failure, and one that passes.

---

## 5. Stages

One pull request each, on its own branch from `main`, in this order. Each starts by taking the next free D-number on `main`. Merging to `main` deploys the live 10x-wiki Worker, so stages 2 to 5 are live there as soon as they merge.

### Stage 1: the release rule and the docs check
- Write `scripts/check-docs.mjs` with checks 1 (for `llms-full.txt`), 2, 3 and 4, and check 5 if you choose it. Add its tests and the CI job.
- Move the working notes to `docs/testing/guide/`.
- Add the rule to `CLAUDE.md` and `RELEASING.md`.
- Record a decision (D161 if still free).
- Fix the broken links the check finds.

**Done when:** CI runs the docs job green on this branch. Each failure has a test that makes it fail. `check-spec` passes. `CLAUDE.md` and `RELEASING.md` carry the rule.

### Stage 2: serve the guide in every install
- Write `scripts/build-guide.mjs` (3.1), routes (3.2), `_headers`, the docs layout and version stamp.
- Extend check 1 to the HTML.
- Spec changes: a new surface in spec 7 and 7.1, and spec 3's front door. UI-SPEC changes for the docs layout.
- Decision with "— spec 7 change, UI-SPEC change".

**Done when:** under `wrangler dev`:
- `/docs/`, a page, its `.md`, `/llms.txt` and `/llms-full.txt` are served with the web app's CSP and `noindex`, signed out;
- tests assert the headers and that there's no inline script or style;
- every page shows "0.5.0" (or whatever `VERSION` is);
- I show screenshots of `/docs/` and two pages at desktop and phone width, light and dark.

### Stage 3: links from the app
- Add Help in the account menu and the shortcuts dialog, and Help on the signed-out pages.
- Add the Learn more table and links (3.6), with the check over their targets.
- UI-SPEC change.

**Done when:** tests find each link on its screen and the check passes over every target. I show screenshots of the account menu, the sign-in page and two screens with Learn more, at both widths.

### Stage 4: the MCP help topic
- Add `get_guide("help")` (3.5), with the guide text passed in from the host.
- Spec 8 change. `for-agents.md` says it exists.

**Done when:**
- tool tests show the topic returns the index with absolute URLs;
- the instructions test still passes (unchanged);
- `ping` and `whoami` output schemas are unchanged;
- I show the topic's output from `scripts/smoke-mcp.mjs` against `wrangler dev`.

### Stage 5: content catch-up
- Fix every 🟡 in section 1.
- Write each new page in section 2, with the ones questions 4 and 5 decide.
- Reorder `llms.txt`, `index.md` and the docs menu by audience.
- Update the glossary and concepts.
- Fold in `docs/user-guide/`, then delete it:
  - the Exchange comparison and "What shouldn't I keep there?" go to `members/personal-memory-banks.md`;
  - the Admin → Health table is already in `install/check-health.md`;
  - the installer pages are for something "not available yet", and the screenshots are from 5 December, so they go.
- This can be split into 5a (stale pages) and 5b (new pages) if it's large.

**Done when:**
- no 🟡 or ❌ is left in section 1;
- the docs check passes;
- each changed page has been read against the code;
- the pages for screens are walked under `wrangler dev`, with notes in `docs/testing/guide/`;
- I show the rendered home page and three new pages at both widths.

### Stage 6: screenshots
- Write `scripts/screens.mjs` with the Playwright decision, `screens.json` (about 15 screens) and the images in their pages.
- Update `REUSE.toml` and add the RELEASING step.

**Done when:** `npm run screens` makes every image from a clean checkout, every image is used and has alt text, `reuse lint` passes, and I show three pages with their images at both widths.

### Stage 7: 10xwiki.com (after question 3)
- Attach the release asset `10x-wiki-docs-<version>.zip`, add the step to RELEASING.md, and publish to the site.
- Point the README's Docs link at the site, and the CLI's agent link at `/llms.txt` or `stable`.

**Done when:** the next release's zip is attached and 10xwiki.com/docs/ serves it, with the version on every page.

Stages 2 to 4 add features, so the next release is a minor one (0.6.0). Its decision is the first with a "Docs:" line.
