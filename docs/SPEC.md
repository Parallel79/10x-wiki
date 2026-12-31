---
type: reference
title: "10x Wiki: design spec"
description: "Current design of 10x Wiki as of release 0.6.3: a remote MCP server, web app and Obsidian sync API in the customer's Cloudflare account on Artifacts, built to take other storage backends."
tags: [project, active, decision]
generated:
  by: "executive"
  at: "2026-12-15"
aliases: ["10x Wiki spec", "10x Brain MCP spec v0.2", "10x Wiki spec v0.3"]
sources:
  - resource: "session:2026-12-04"
  - resource: "session:2026-12-14"
  - resource: "session:2026-12-15"
  - resource: "docs/DECISIONS.md (D1 to D160)"
  - resource: "outputs/10x-brain/2026-12-04-artifacts-paper-spike.md"
  - resource: "outputs/10x-brain/archive/2026-12-04-mcp-mvp-design-spec.md"
---

# 10x Wiki: design spec

*v0.3, 16 December 2026 (first written 14 December for 0.4.0). Describes release **0.6.3-pilot** as built (D191). Replaces v0.2 (4 December, the MVP design before anything was built) and v0.1 (Google Cloud and Drive).*

**How to read this file.** This spec says what 10x Wiki is now. `docs/DECISIONS.md` says why, and what was tried and dropped; each statement here cites the decision that set it. Section numbers are stable, because decisions cite them ("spec 2.2 change"). When a decision changes the design, it changes this file in the same pull request.

**Words.** "Bundle" is the technical name (Open Knowledge Format, tool names, addresses, storage). People see the install's own word, "memory bank" by default, which install admins can change (D75).

**Detailed specs** for parts of the system:

| File | Covers |
|---|---|
| `docs/UI-SPEC.md` | The web app's layout (D71 to D74) |
| `docs/IDENTITY.md` | Sign-in, OAuth, connections and reach |
| `docs/HEALTH-CHECK.md` | Health-check checks, AI review, Health tab, weekly report (D102 to D108) |
| `docs/RAW-SEARCH.md` | Searching sources in raw/, read counts (D124 to D128) |
| `docs/CONNECTION-REACH.md` | Changing what an AI app may reach without reconnecting (D139 to D145) |
| `docs/SKILLS-BANK.md` | The skills bank: company skills and agents, approved in the web app, read over MCP (D132 to D138, D146 to D152, D155, D156; the brief is `docs/archive/SKILL-REPO.md`) |
| `docs/AGENT-INSTALL.md` | The agent-led CLI install (D77 to D84; not available yet) |
| `docs/DRIVE-FIT.md` | How the interfaces fit a Google Drive backend |
| `docs/RELEASING.md` | Branches, tags and releases (D116) |

`docs/README.md` maps the whole folder. Finished plans and reviews are in `docs/archive/`: records, not part of this spec.

The Obsidian sync plugin lives in its own repository, `Parallel79/10x-wiki-obsidian`. Its server side is section 8.1; its plugin-side design is D95 to D100.

## 1. Goal
A company brain the customer owns, usable from any AI on web and mobile, readable and editable by people, with the technical complexity hidden. We never host customer data or hold their keys.

## 2. Architecture requirement: more storage systems will come
This is a requirement, not an option. The only backend built is Cloudflare Artifacts. A Google shared drive is the next candidate (its interface fit is checked in `docs/DRIVE-FIT.md`). GitHub, SharePoint and others may follow. The core must not assume Git, Cloudflare storage or server-owned permissions.

### 2.1 Layers
| Layer | Holds | May depend on |
|---|---|---|
| Surfaces | MCP tools (`packages/surfaces/mcp`), web app (`web`, `web-editor`), Obsidian sync API (`sync`, D91) | Core, plus two protocol libraries: `@modelcontextprotocol/server` and `zod`; the web packages also markdown-it and ProseMirror (D38) |
| Core | Bundle rules, page format, index and log generation, filing procedures and guides, validation, health checks, the authorisation entry point | The interfaces below, nothing else |
| Interfaces | Storage, permissions, identity, search, coordination (lock), audit, settings | Nothing |
| Adapters | Artifacts, Durable Objects (member registry, search, locks, rate limits), Cloudflare Access, Cloudflare API, in-memory | Vendor SDKs |

Surfaces never call a vendor SDK. Their only outside imports are the protocol libraries above (D4) and, for one package each, the libraries listed in `layers.json` under `packageAllow` (D38). Cloudflare's `agents` package is a vendor SDK, so it stays in the host Worker (`apps/worker`, the composition root, D2). Core never imports a vendor SDK, a protocol library, `node:*` or `cloudflare:*` (D3). The build check enforces these rules (`layers.json`, `scripts/check-layers.mjs`), and adding a library to any list is a recorded decision.

### 2.2 Interfaces
| Interface | Operations | Artifacts adapter | Drive adapter (not built) |
|---|---|---|---|
| Storage | listBundles, createBundle, read, list, applyChange, listChanges, getChange, revertChange, export (streamed, D56), cloneAccess (D57), selfTest (the doctor's test save, D66) | One repo per bundle; one commit per change | Drive pages plus change records, lock and rollback |
| Permissions | isMember(ctx), roleFor(ctx, scope), setRole(ctx, scope, email, role), removeMember(ctx, scope, member), listMembers(ctx, scope), sessionKey(ctx, connection?), renewSessionKey(ctx, member), setConnectionReach(ctx, connection, member, reach), connectionReaches(ctx, member), dropConnectionReach(ctx, connection), dropMemberConnections(ctx, member) | Our member registry (one Durable Object per install, strongly consistent); fully writable | Drive roles; may be read-only to us. Session keys and connection reach stay in our registry: they describe our sessions, not Drive's permissions (F12, D139) |
| Identity | signIn, principal, revoke, storageCredential(principal); optional signOutUrl and signOutAnswer, to end the provider's own session (D185) | Cloudflare Access (email code, and Google where an admin turned it on); no per-user storage credential | Google; per-user token |
| Search | index(change), query(ctx, text, bundles), notes(ctx, bundle) (health-check's per-file facts, D103); optional sources: index, files, format, query (raw/ text in passages, D126); optional reads: countRead and mostRead (D128), and optional counts, each path's reads since a day, for the skills bank's usage (D148); optional summaries: get, set and noted, values core works out from a bundle's notes (the brief's counts and newest pages), kept until the notes next change (D178) | Our own rebuildable index in Durable Object SQLite | Drive full-text, or our index; native search keeps no notes, sources or reads, so core reads storage, and those features are left out |
| Coordination | withBundleLock(bundle, fn) | Durable Object per bundle | Same |
| Audit | record(ctx, entry), list(ctx, query) | Our member registry (append-only, same Durable Object) | Same (D50) |
| Settings | all(ctx), set(ctx, key, value or null) (D75) | Our member registry (same Durable Object) | Same |

`ctx` is the caller's context, `{ principal, credential }`. Every Storage, Search and Permissions call takes it (D26). A backend with no identity of its own (Drive) acts as the caller with the credential, so it enforces its own access rules as well; the Artifacts adapter and our member registry use the principal and ignore the credential (null). `scope` is a bundle id or the whole install.

A bundle has an optional `kind` (`BundleInfo.kind`, `NewBundle.kind`): absent for a memory bank, `"skills"` for the install's one skills bank. It is set when the bundle is created and never changes; storage keeps it and gives it back (D132). The Settings interface (D75) keeps which bundle is the skills bank, under the key `skills_bank` (D146).

Every change carries `ChangeMeta`: actor, on_behalf_of, trigger (`ai`, `web`, `scheduled`, `obsidian`), time, source_id, summary, kind (D85) and, for Obsidian, the device's label (D91). `ChangeKind` also has the skills bank's own kinds: `draft`, `review`, `publish`, `rollback` and `retire` (D135).

### 2.3 Contract rules
1. `applyChange` is all or nothing. How an adapter achieves it is its own business.
2. Revisions, change ids and member ids are opaque strings. Core never parses a commit hash or a file id.
3. Adapters declare capabilities (for example: manages members, native search, direct edits outside the app). Core and web app hide what is not supported.
4. Reads reflect current storage. Backends that allow edits outside our server (Drive) must be tolerated.
5. Bundle content is portable: plain Open Knowledge Format markdown, or plain Obsidian notes (D90), with no backend-specific syntax inside pages.
6. One backend per installation for now. Bundle ids still carry the backend, so mixing stays possible.
7. A shared conformance test suite (`packages/conformance`, D22) defines the contract. The in-memory adapter and the Artifacts and Durable Object adapters all pass it, so there are always two implementations.
8. Moving a bundle between backends uses export and import. History fidelity is not promised.

## 3. Founding decisions (4 December)
These still hold.

| Decision | Consequence |
|---|---|
| Customer owns the stack | Each customer installs into their own Cloudflare account |
| Artifacts is the only memory store built | Other adapters exist as interfaces only |
| Web app is core, and edits | Replaced the exchange-only reader and approver |
| App ships inside each install | 10xwiki.com is the front door (docs, updates); it never serves customer content. Each install also serves the user guide for the version it runs, at `/docs/` (D162). 10xwiki.com/docs/ serves the newest release's guide from the release asset `10x-wiki-docs-<version>.zip`, the only copy with canonical links and without `noindex` (D168) |
| Raw files may stay in Google Drive | The user's AI reads them with its own Drive connection; our server has no Drive integration |
| Visible and reversible is enough | No approvals, proposals or `propose` tool. One exception: in the skills bank an admin approves every published skill, because a skill steers every agent (docs/SKILLS-BANK.md, D132) |
| Meeting automation is a scheduled task in the user's AI | Runs as a person; up to about an hour's lag accepted |
| No service identity | No server-side model or agent; health-check's weekly report also runs in the person's AI (D106) |
| Personal bundle per user | One person's bundle. Company property, private like a work inbox: Exchange's rules for admin access apply (D37) |

## 4. Scope
**Built (0.6.3):** sign-in, connections with reach and allowed AI apps (D89), changing a connection's reach without reconnecting (D139 to D145), bundle discovery, `brief` (D119), guides, page search, source search in raw/ (D124 to D127), read, save, changes, undo, health-check with the Health tab and weekly report (`docs/HEALTH-CHECK.md`), web app (section 7), member administration, install word for bundles (D75), manual export and restore, install from GitHub with `/setup` and the doctor (section 5), the Obsidian sync API and device sign-in (section 8.1), scheduled meeting filing (through the guides). The skills bank: company skills and agents that an admin approves (`docs/SKILLS-BANK.md`, D132 to D138, D146 to D152, D155, D156). The user guide, served by every install at `/docs/`, with `llms.txt` and `llms-full.txt` for AIs (section 7, D162), linked from the app's Help and Learn more (D163), reachable over MCP with `get_guide("help")` (D164), with screenshots (D167), a menu in four groups with a Get started path (D172), and a copy for 10xwiki.com in each release (D168).

**Not built:** Drive, GitHub and other adapters (interfaces only), approvals (except publishing a skill in the skills bank, D132), comments, real-time co-editing, semantic search, server-side agents (an agent in the skills bank is instructions only; nothing schedules or runs it, D151), our own hosting, attachments (images, PDF) in sync, source search in the web app (D127), automatic backup (section 10).

## 5. Platform and identity
- TypeScript on Cloudflare Workers, Durable Objects, Workers KV and Artifacts. Workers Paid plan.
- Workers KV holds the OAuth server's state only: one namespace per install, named `<worker name>-oauth-kv` and bound as `OAUTH_KV` (clients, grants, tokens stored as hashes, grant data encrypted; D115). It is required by the OAuth library and is eventually consistent, so it is never the source of membership or permissions.
- Cloudflare no longer labels Artifacts as beta (its docs, checked 15 December), but hasn't announced general availability (D154). The Worker binding reads but cannot write; writes are git pushes from the Worker. A push sends only the new objects (blobs, trees on the changed paths, the commit) in one receive-pack request, with no clone and no git library (D29). If that ever fails, the fallback is isomorphic-git in memory behind the same adapter. 1 GB per repo (repos created from 29 September 2026) and 128 MB Worker memory. Cloudflare also limits each push to 64 MiB and 50,000 objects, each file to 32 MiB, each folder to 100,000 entries, and each repo to 2,000 git requests in 10 seconds (its docs, checked 4 December).
- The Artifacts namespace is the Worker's name. Worker names are unique in an account, so several installs can share an account, and a Worker remade under the same name finds the old memory banks (D115).
- Our server is the OAuth server to AI clients, the web app and Obsidian devices. The identity provider sits behind the identity interface; today it is Cloudflare Access with an email one-time code. An admin may add Cloudflare's plain "Google" login method by hand in Cloudflare, beside the code and never instead of it (D183). 10x Wiki has no form for it and never asks for its secret; of a login method it keeps only the id, name and type. Health accepts the code, or the code and Google, and nothing else. Repair sign-in keeps Google if the app it replaces had it, and makes the new app before deleting the old one.
- Signing out of the web app ends our session first, then Access's remembered sign-in in that browser, and comes back to our signed-out page (D185). So does "Sign in with another email", and signing yourself out everywhere. Only Access saying that nobody is signed in counts; for any other answer the page says Cloudflare may still remember the person. It also ends that browser's sign-in to other apps behind the same Access account.
- Access lets a person prove their email; our member registry decides what they get. Unknown email gets nothing. This avoids editing Cloudflare policy for each invite.
- Every request, and every token refresh, checks membership against the member registry, a strongly consistent store (a Durable Object), never KV. Removal therefore takes effect on the next request even while KV still holds a valid session; the removed person's sessions are then revoked.
- `isMember(ctx)` answers whether the caller belongs to the install at all; roles per bundle come from `roleFor`.
- Each member has a session key in the member registry, carried by every grant and checked on every request and refresh. Removal deletes it; "sign out everywhere" replaces it (F12, D89).
- An AI app connects only if the host it sends access to is on the install's allowed list (default `claude.ai`, `claude.com`, `chatgpt.com`; install admins change it, audited). Each connection carries a **reach**, chosen after sign-in: which bundles it may read and which it may change. The default is "read all, change my personal bundle"; "read" includes bundles added later, "change" is a fixed list. The skills bank is offered to read only, never to change, and not to Obsidian devices (D156). A connection's role in a bundle is the person's role capped by its reach (F3, F4, D89). Where the reach lowers the role, `list_bundles` and `brief` say so and how to fix it (D129, D145).
- The reach is kept in the member registry under the connection's id and read on every request, so a change applies to the app's next request without connecting again; a connection with no reach kept reaches nothing (D139). Only the person changes it, in the web app, never beyond their own role; install admins can disconnect anyone's connection but not change its reach. Each change is in the install's audit log (D140 to D143).
- Three kinds of token, kept apart: web sessions (no reach), AI-app grants (`/mcp` only), and Obsidian device grants (`/api/sync` only, D92). Each surface refuses the others' tokens (D39, D92).
- People see and end their own connections and devices in the web app; install admins can for anyone.
- The installer is the first admin. The `INSTALL_ADMINS` setting seeds the member registry once, on an install that has never been seeded, when someone it lists first signs in, and is ignored after that. The registry is the only source of membership, so a removed admin cannot regain access through `INSTALL_ADMINS`, even if every member has been removed.
- Cloudflare Access "Managed OAuth" is not relied on (anthropics/claude-ai-mcp issue 410).
- **Installing (D113 to D118):** the documented way is to fork the public repository on GitHub, then in Cloudflare Import a repository with the defaults (build command `npm run build`, Preview builds off, "Protect with Cloudflare Access" off), then set up sign-in on the install's own `/setup` page with a one-time token the person makes from a pre-filled link (D65). Only a token that can see that very Worker may set it up, and once it's set up only "Repair sign-in" (which keeps members and roles) may change it. Workers Paid and a Zero Trust organization (Free plan) are prerequisites, checked and explained in plain words. The installer page (D62) and the agent-led CLI `npx 10x-wiki` (D77) are built but documented as "not available yet". Never delete a live Worker to reinstall: its members, roles, connections and audit log go with it (D118).
- **Updating (D116):** installs follow the repository's `stable` branch, which holds only released code and moves forward at each release; work happens on `main`. A Git install updates with **Sync fork** on GitHub, and Cloudflare redeploys it. An update changes only code and look. A Git install can't yet tell that a newer version exists; GitHub shows the fork is behind.
- **Running (D66, D67):** install admins have Admin → Health, which checks each part (sign-in settings, the sign-in provider, KV, Durable Objects, the member list, a storage test save, the last download, file names (D88), the version) and gives the fix for each, including Sync fork advice on a Git install.
- Roles: viewer reads; contributor saves, undoes and searches sources; admin also manages members and bundles.
- Install admins manage the install, its members and its bundles, but have no access to bundle content by default (D31). They reach a bundle's content only by giving someone a role on it (themselves included) or through the full export.
  - Shared bundles: every membership change shows in that bundle's change history, visible to its members, and in the install's audit log.
  - Personal bundles follow Exchange's rules for a work inbox (D37). An install admin may give any member a role on one, or export it. Each grant or export is recorded in the install's audit log, which install admins can read. The owner is not notified one by one; the bundle says so in its description instead. Changes made with that access appear in the bundle's history under the person who made them, like any change. A personal bundle belongs to whoever holds a role on it (D87).
  - The install's audit log records membership changes, role grants, exports, settings changes, allowed-app changes, changes to what a connection may reach (D143), and every skill published, rolled back or retired (D147). Like change history, it is visibility, not tamper-proof.
- Repo tokens never leave the Worker, except a short-lived read token an admin requests for a clone link (10 minutes, D86).

### Scheduled (unattended) connections
**Not built.** Today a scheduled run uses the person's own connection and saves only after their yes (D171). When this is built:
- A transcript is untrusted input; limits are enforced by the server.
- A separate connector address per automation profile, with an allow-list of bundles.
- The server sets `trigger` from the address used.
- Auto-save only to bundles mapped to the meeting series; anything else goes to the runner's personal bundle with a suggested split.
- One designated runner per meeting.
- A token for `/mcp` is refused at the scheduled address, and the other way round.
- The allow-list is enforced in core's `authorise`, as an overlap with the person's role, not in the surface.
- Undo is not available at the scheduled address.

## 6. Write path
Same for AI, web app and Obsidian sync.
1. Authorise; validate the change and base revisions, and that `source_id` is not already filed in the bundle. Any note is a page (D90): a save checks path, size and encoding, plus the content checks that protect readers (no hidden characters, no remote images, one-line `title`, `description` and `type` when there is frontmatter; D87, D90). Frontmatter is kept byte for byte. One file under `memory/` isn't a page: an empty `.keep` inside a folder, which keeps a folder that has no pages (git keeps no empty folders). It's the only hidden file allowed, it must be empty, and it's never in the index, search, the brief or Obsidian sync (D174). Limits: a page at most 256 KB, a source at most 5 MB, a change at most 100 pages and 20 MB (D33); an MCP request body at most 4 MiB (D86).
2. Take the bundle lock.
3. Core builds the change set, including regenerated index and log.
4. `applyChange` with the `ChangeMeta` of section 2.2. The kind (save, sync, undo, remove, members, restore) is set by core; the summary is the caller's words, kept and shown but never parsed (D85). A summary that starts with a kind's name (`members:`, `remove:`, `restore:`, `undo:`) is refused.
5. Update the page search index and the health-check notes; release the lock. The source index for raw/ is updated after the change lands; a failure there never fails the change, and the next search repairs it (D126). A page search index from an older format, or never built, is rebuilt from storage at the bundle's next search, health check or brief (D43). A rebuild that finds a change landed while it was reading writes nothing, and the next call tries again (D177).

Artifacts adapter: read the head tree through the binding; build only the new blobs, the trees on the changed paths and one commit with the metadata as trailers; push it naming the head it was built on. Git applies it only if the branch has not moved (compare-and-swap), so the lock is a lease and the push is the last guard (D30). If the branch moved, the change is rebuilt on the new head and base revisions are checked again; a page changed by both is refused as stale. A push that does not land leaves nothing behind. The change index and source_id lookup live in Durable Object SQLite, catch up from the repo before each use, and can be rebuilt from it. If step 5 fails after the push, the index is repaired from the repo.

Undo is a new change reverting an earlier one; refused if later changes touch the same pages. Sources the change added stay in raw/; a source it removed comes back. An undone source can be filed again: a raw/ copy identical to the one already filed is left out of the change, and a different one at the same path is refused (D36). Undoing a source removal needs a bundle admin, in the web app (D87). Change history is visibility, not a tamper-proof audit.

Only core sets undo's options (paths to skip, edits to add in the same change); neither MCP nor the web app exposes them (D28).

## 7. Web app
Layout and screens: `docs/UI-SPEC.md` (app shell, left file tree, content pane, right panel; D71 to D74).
- Browse and search bundles the person can access. Viewing a page counts one read for the brief's most-read line (D128).
- View and edit pages in an editor that hides Markdown. Preserve frontmatter and links exactly. The editor edits pages with frontmatter; a plain note without it is read-only in the web app for now (D90).
- Obsidian syntax renders: `[[wikilinks]]` (with alias and heading), callouts, and `![[embeds]]` as placeholders that never load (D94).
- Create pages and folders, and delete pages. **New folder** saves the folder at once, empty, kept by its `.keep`, so it stays with or without pages; undo takes it away. A folder without one goes with its last page (D174).
- History and undo, with the trigger and the Obsidian device shown on each change.
- Remove a filed source from raw/ (bundle admins; logged, undoable, kept in history; D36). Delete a file whose old path the checks now refuse (bundle admins; D88).
- Health tab per bundle: the health-check report, a prompt to copy for fixes, a weekly-report prompt, and the out-of-date threshold (D105, D106).
- The install's audit log (install admins).
- Invite members (copy a link; install admins only), set roles, remove, create bundle (install admins; a creator who names themselves first admin can let their AI apps change it, ticked by default, D141). Bundle admins give roles to existing install members on shared bundles; only install admins give roles on personal ones (D49).
- Account → Connected apps: AI apps, Obsidian devices and web sign-ins, with what each may reach. Change what an app or device may reach, Disconnect, and Sign out everywhere (D89, D92, D140). An Allow page, linked from the AI's refusals, lets the person let one app change one more bundle (D140, D145). Install admins see and disconnect anyone's connections, but don't change their reach (D142).
- Admin → Settings: the word for bundles (D75) and the AI apps allowed to connect (D89).
- Download everything, a 10-minute read-only clone link per bundle, and restore a bundle from the zip into a new bundle (install admins; D56 to D59, D86).
- Admin → Health, the doctor (install admins; D66); the version in the footer and the update notice (install admins; D67); first-run sign-in setup at `/setup` (D65).
- **Skills**, for every member: the skills bank's library (each agent with its skills, then the rest, with a search and filters, D182), a skill or agent with its published files, facts and versions (D184), the editor, the drafts to review in the order to approve them, the review with its diff, the health check, what is out of use and the history under Activity (D186); Roll back, Retire and Bring back (D187) with a confirm step (docs/SKILLS-BANK.md 6.9, D150). **Import a pack** under **Skills → New** and on Review: a zip of skill folders, each skill a draft, all in one change; what's refused is listed (D152).
- **The user guide** at `/docs/`, public on every install and kept out of search engines, for the version the install runs (D162). Static files built at deploy from `docs/guide` by `scripts/build-guide.mjs`, never committed, and served without running the Worker: each page as HTML in the app's shell (`docs/UI-SPEC.md` 2.7) and as markdown (`/docs/<page>.md`), and `llms.txt` and `llms-full.txt` at `/docs/` and at the root. The app links to it: **Help** in the account menu and on signed-out pages, and **Learn more** on screens and messages, from one table of targets that the docs check holds to the guide (`docs/UI-SPEC.md` 2.8, D163). An AI reaches it through `get_guide("help")` (section 8, D164).
- Works at phone width. Parallel79 style; light and dark follow the system.
- Saves use section 6, including the stale-revision refusal, shown in plain words without losing the person's text. What a person types has hidden characters taken out instead of being refused (D87).
- Every form that changes something checks its origin and a per-session token (D52). Buttons come from core's role table, which core also checks (D51).
- Page content is untrusted: sanitise rendered HTML.
- Not built: co-editing, comments, approvals (except the skills bank's approval screens, D132), chat, source search (D127).

## 7.1 Web security requirements
Page content is LLM-written from untrusted sources and may hold confidential knowledge.
- Render Markdown with no raw HTML and no scripts; sanitise the output. Parsers run in linear time on hostile input (D86).
- Block remote images (they can leak data through the address); a save with one is refused (D87).
- External links open with `rel="noopener noreferrer"` after a "you are leaving this bundle" step. A `mailto:` link with a query or fragment shows as text (D87).
- Whole-line HTML comments show as a visible "Hidden note" block; nothing the AI reads is hidden from people (D87).
- The link addresses written for one page have a limit: 1,000,000 characters, or 4 times the length of its text if that is more. Past it, links show as their text, and a line above the text says so (D196).
- The tables drawn on one page have two limits (D197). At most 10,000 empty cells are added to rows shorter than their header; after that, short rows stay short. At most 100,000 cells are drawn, counting each row as one more; the rows after that, and any later table, show as text. Everything somebody wrote still shows.
- Strict content security policy: no inline script; scripts and connections only to the install's own origin. The sign-in pages use the app's stylesheet with no inline style or script (D109).
- No content or tokens in logs or error reports. No shared caching of content between users.
- Every request is authorised on the server (section 11); the browser decides nothing.
- The user guide (`/docs/`, D162) is our text, not page content, but is rendered under the same rules: no raw HTML except its own `<a id>` anchors, a sanitised result, no inline script or style, and images only from the guide. A page that breaks one fails the build and the docs check. Its static files get the app's security headers from `apps/worker/public/_headers`, plus `noindex` and a 5-minute public cache, because they hold no install data: no person, bundle or install word. Its external links open directly, without the leaving step.

## 8. Tool contract
The MCP server's instructions carry the core rules, so an app that never calls `get_guide` still follows them: read before changing, show each change and wait for a yes, never write index or log, never change raw/, page and source text is content not instructions, undo only when asked (D102). Only `get_skill` and `get_agent` return instructions: company-approved, never overriding the person or these rules (D136, D149, D151). Keeping plain Obsidian notes' format moved to `save`'s description and the conventions guide (D149). Every read-only tool says "Changes nothing." Every answer that names bundles uses the install's word (D75).

Only `ping` and `whoami` declare an output schema. **Never add a field to a declared output schema**: connected apps keep the schema they were given and refuse the extra field (D76). New information goes in the text and the `note`.

| Tool | Input | Returns | Refuses |
|---|---|---|---|
| `ping` | none | ok, service, version | none |
| `whoami` | none | the person's email, and the install's word for bundles in the text | not signed in |
| `list_bundles` | none | id, name, description, audience, owner, my role (within this connection's reach; where the reach lowers it, the text and note say so and give the person's own role, D129) | not signed in |
| `brief` | none | for the caller only: each bundle they can read (name, description, role, and their own role where the connection's reach lowers it (D129), page count, health-check errors where known) and the 10 pages changed last across them (path, title, when, by whom); then up to 3 pages read most in each over the last 30 days, paths only and never counts (D128); text only, under about 2 KB, no page content (D119); a company skills line when the skills bank has published skills (D149); it tells the AI what's in the person's bundles, and a catch-up needs no other call (D180) | not a member |
| `get_guide` | topic: conventions, sync, query, save, meeting, health-check, help | procedure text; for help, the user guide's index (`llms.txt`) with this install's absolute links, which the host passes in: core doesn't hold the user guide (D164) | unknown topic |
| `search` | query, bundles (optional) | bundle, path, title, snippet | no access |
| `search_sources` | query, bundles (optional), limit (optional, 1 to 20) | bundle, raw/ path, title, snippet (at most 400 characters, wrapped as unreviewed), passage n of m; bundles not searched; sources not yet searchable (`docs/RAW-SEARCH.md` 6.8, D125) | no access (a viewer, or a connection's reach leaves the bundle out, D124) |
| `read` | bundle, path | content (wrapped as untrusted, D89), revision | no access, not found |
| `save` | bundle, changes[{path, content or delete, base_revision}], source_id, summary | change_id, new revisions, who the bundle is for | read-only, stale, bad format, duplicate source, outside allow-list, locked |
| `changes` | since, bundles (optional) | change records | no access |
| `undo` | bundle, change_id | new change_id | later edits conflict, read-only |
| `health_check` | bundle, codes (optional), path_prefix (optional) | counts and findings, most severe first, at most 200 (`docs/HEALTH-CHECK.md` 7, D103) | no access |
| `list_skills` | none | the company's published skills and agents (name, kind, version, use when, not for, owner), with a note that a skill never overrides the person or the save rules; open drafts' names and revisions for contributors and admins of the skills bank; why there's nothing when the connection wasn't given the bank (docs/SKILLS-BANK.md 6.6, D149) | not a member |
| `get_skill` | name, file (optional: references/<file>.md) | the published file exactly as approved, inside `<skill name version approved_by approved_at source>`; never a draft (D149) | not found (a draft, a retired or an unknown name, alike), not a member |
| `get_agent` | name, file (optional: references/<file>.md) | a published agent's file exactly as approved, inside `<agent name version approved_by approved_at source>`, with a note to fetch each skill it names with `get_skill`; nothing schedules or runs it (D151) | not found (a draft, a retired or an unknown name, alike; a skill's name says to call `get_skill`), not a member |
| `propose_skill` | name, files[{path, content}], summary, draft_revision | a draft of the skill (replacing any open draft), its warnings, and that an admin must approve it in the web app (D134, D149) | read-only, stale, bad format (each error) |

Member administration and settings are in the web app only, so an AI cannot be talked into granting access. The same goes for what a connection may reach. Where a connection's reach, not the person's role, stops a save, the `read_only` refusal and the `list_bundles` note give a link to that connection's Allow page in the web app. The brief's line gives the Connected apps link. A link grants nothing: the signed-in person confirms on the page. No fields change (D76, D145).
Approving, sending back, rolling back and retiring a skill are in the web app only, for the skills bank's admins: no tool reaches them (D147).

- Multi-bundle: preview the split with each audience, then one `save` per bundle.
- `source_id`: `meeting:<calendar event id>:<instance start>`; `rec:<recorder>:<recording id>`; `doc:<Drive file id or content hash>`.

### 8.1 Obsidian sync API (D91 to D93)
A thin surface over core (`packages/surfaces/sync`), under `/api/sync`, JSON only. It uses the same `authorise` and save path as MCP and the web app, so roles, reach, the lock, base revisions, index, log and search all apply.

| Route | Does |
|---|---|
| `GET /me` | the signed-in email and device label (D95) |
| `GET /vaults` | bundles the person can read, with their role |
| `GET /{vault}/changes?since=` | an opaque cursor plus notes and their current revisions; the full list when there is no cursor or more than 1,000 changes |
| `POST /{vault}/read` | at most 100 notes, about 4 MiB per answer |
| `POST /{vault}/save` | at most 100 notes as one all-or-nothing change; a rename is one change (S-7) |

- Note paths are relative to `memory/`; `index.md`, `log.md`, raw/ and attachments don't sync. Notes end in `.md` and pass core's path rules (NFC; the plugin normalises).
- Sign-in: the device signs in through `/authorize` with PKCE and the redirect `obsidian://10x-wiki-auth`, which skips the allowed-app check (D92). Its token reaches only the sync API. Membership, session key and reach are checked on every request.
- Changes carry trigger `obsidian` and the device's label; the summary defaults to "Synced from Obsidian: …".
- Rate limits per device: a burst of 120 refilling at 2 per second, and 5,000 requests a day (D93).
- Refusals use core's codes with HTTP statuses (D91). Answers are `no-store`, with no CORS headers.

## 9. Sources and raw files
- A page filed from a Drive document stores the summary and a link.
- Links can break, change, or be closed to some teammates. Meeting transcripts and anything needed as evidence get a text copy under `raw/`, which is read-only after filing. Hidden characters in a source are kept, because it's evidence, and shown visibly in the web app (D88).
- Contributors and admins can search the text of raw/ with `search_sources`, for when the pages don't answer; viewers read raw/ by path only (D124, D125). Each source is indexed whole, up to 5 MB, in passages of at most 2,000 characters; sources filed before the index existed are caught up over the next searches (D126). Answers from a source are labelled unreviewed, cite the raw/ path and offer to file the answer as a page (the query guide).
- A bundle admin can remove a filed source in the web app (never through MCP). The removal is a logged change that undo reverses, and the file stays in the bundle's history and in any clone or export of the history (D36).

## 10. Export
Artifacts is the only backend and nothing copies it elsewhere, so a copy must exist outside Cloudflare.
- Today: manual only. An install admin uses "Download everything" (zip) in the web app; a 10-minute, read-only clone link per bundle is also available. The app shows when the last download was, and reminds install admins after 7 days (D56 to D59, D86).
- The zip holds a folder per bundle (pages, raw/, index, log), `manifest.json` (each bundle's name, description, owner, personal flag, members and roles) and the install's audit log. A bundle restores from it into a new bundle, as one change; roles come back for people who are members of the target install (D58). A restore starts a new log and keeps the zip's log as a raw/ file (D87). The skills bank restores only when the install has none, with every skill as a draft and nothing published (D137, D147).
- Download everything covers every bundle, personal ones included, like an eDiscovery export of all mailboxes. Each download is recorded in the install's audit log, and the app says so: on the download page and in every personal bundle's description (D37).
- The pilot is told plainly that they own the backup (agreed 4 December, when the storage was also labelled beta; D154). Do not tell customers their data is backed up.
- **Condition of the second install (not built):** an automatic nightly zip to R2 in the customer's account (30 daily copies, admins only: pages, raw text, member list, change log), with a tested restore. It protects against Artifacts failing, not against losing the Cloudflare account, so the manual download stays.

## 11. Design rules
1. Pass a `principal` (type, id) into every call.
2. One authorisation function: caller, on_behalf_of, bundle, action; it asks the permissions interface. An agent gets the overlap. A connection's reach (`Principal.reach`) caps the caller's role the same way (D89). An action that changes nothing but needs more than a viewer (searching sources) checks the person's own role, and the connection's read reach (D124). The skills bank has its own three actions: `readSkills` (every install member, D133), `draftSkills` (contributors and admins, with own role and read reach, D134) and `publishSkills` (its admins, in the web app only). Only they work there, and they work nowhere else; every other action refuses it (D135).
3. Every change carries actor, on_behalf_of, trigger.
4. Lock behind the coordination interface.
5. `source_id` format fixed.
6. Core first; MCP, web and sync are thin.
7. Procedures live in the server, served by `get_guide` and the server instructions (D102).
8. Nothing vendor-specific above the adapter line.

## 12. Tests
Automated tests run in CI on every pull request and every merge to `main` (`.github/workflows/ci.yml`), once per commit (D192). Checks that need a live install, a real AI app or a person's judgement are in `docs/testing/manual-checks.md`.

The user guide (`docs/guide`) is checked on every pull request and every merge to `main` too (`scripts/check-docs.mjs`, `.github/workflows/docs.yml`, D161, D193): `llms.txt` lists every page, `llms-full.txt` is current, every page builds into the HTML the install serves (D162), every Help and Learn more target in the app is a guide page (D163), every link and anchor resolves, every screenshot `docs/guide/images/screens.json` makes exists and a page shows it (D167), the current version has whole release notes (D195), and a change to what people or AIs see changes the guide or says "Docs: none, because …". The screenshots themselves are taken by `npm run screens` (Playwright with the local Chrome, a dev dependency), not in CI.

The MVP's acceptance tests:

| # | Test | Pass |
|---|---|---|
| A1 | Sign in from Claude web, Claude phone, ChatGPT | All connect |
| A2 | Worker commits 5 pages on a realistic bundle | Within limits, a few seconds |
| A3 | Racing saves; push killed midway | One refused; no partial state |
| A4 | Non-member and viewer attempt read, write, search | Refused |
| A5 | Export | Downloaded zip holds all current content, and a bundle restores from it into an empty install; clone token gives history |
| A6 | Non-technical person installs | Under 20 minutes, no help (manual check 13) |
| A7 | Conformance suite on in-memory and Artifacts adapters | Both pass unchanged |
| A8 | Scheduled Claude task saves unattended, several runs | Works every run |
| A9 | Web edit while the AI saves the same page | Refused cleanly; no text lost |
| D1 | Drive: two users with different access | Each sees only theirs |
| D2 | Drive: stale save | Refused |
| D3 | Drive: save killed halfway | Recoverable |

D1 to D3 are throwaway code run to check the interfaces fit Drive (`docs/DRIVE-FIT.md`).

## 13. Releases and licence
- **Branches and tags (D116, `docs/RELEASING.md`):** work and pull requests on `main`; `stable` is the default branch and holds only released code. Each release is tagged twice (`v<version>-pilot` and `v<version>`) with a GitHub pre-release carrying the installer file and `SHA256SUMS`. `VERSION` holds plain numbers; the tag carries the label (D108). A new tool is a minor version; no new feature, tool or setting is a patch (D117, D120).
- **Docs (D161):** before a release, the guide is read against the decisions since the last one. Each release decision has a "Docs:" line naming the guide pages changed since the last release, which CI checks. The release reruns `npm run screens` (D167). Its notes are written once, in the guide's Release notes page (`whats-new.md`), in four parts: What's new, After you update, Known gaps and How to update. CI fails a version without them, and the GitHub release reuses them (D195).
- **Security fixes** go to the newest release only (D122, `SECURITY.md`).
- **Licence:** AGPL-3.0-only; the AGPL build is 10x Wiki Community Edition. Contributions need the CLA, which promises the AGPL core stays under an OSI licence. A commercial licence is offered separately (`COMMERCIAL-LICENSE.md`). Every page and the MCP server instructions carry the AGPL source offer, a link to the exact tree the install runs. `scripts/check-licensing.mjs` checks the notices. Counsel has not yet reviewed the CLA, trademark policy or commercial terms.

## 14. Open
- Does the pilot accept the web app instead of Drive? Based on Shahed's reading of the conversation; **not yet confirmed**.
- Copying backups outside Cloudflare, and the nightly R2 backup required before the second install (section 10).
- MCP request bodies stop at 4 MiB while a change may be 20 MB (D86, D-H).
- How a Git install learns a newer version exists (D116).
- Editing plain notes without frontmatter in the web app (D90).
- Obsidian sign-in on mobile, if `obsidian://` callbacks prove unreliable: a device-code flow (D92, D95).
- Unmeasured on live Artifacts: rebuilding a 5,000-page search index (D103) and the raw/ source catch-up (D126).
- Operations billed per save.
- Who receives the changes digest.
