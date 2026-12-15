---
type: reference
title: "10x Wiki MVP: design spec"
description: "Current design of the 10x Brain MVP: a remote MCP server and web app in the customer's Cloudflare account on Artifacts, built to take other storage backends."
tags: [project, active, decision]
generated:
  by: "executive"
  at: "2026-12-04"
aliases: ["10x Wiki spec", "10x Brain MCP spec v0.2"]
sources:
  - resource: "session:2026-12-04"
  - resource: "outputs/10x-brain/2026-12-04-artifacts-paper-spike.md"
  - resource: "outputs/10x-brain/archive/2026-12-04-mcp-mvp-design-spec.md"
---

# 10x Wiki MVP: design spec

*Draft v0.2, 4 December 2026. Replaces v0.1 (Google Cloud and Drive). Nothing here has been built or run.*

## 1. Goal
A company brain the customer owns, usable from any AI on web and mobile, readable and editable by people, with the technical complexity hidden. We never host customer data or hold their keys.

## 2. Architecture requirement: more storage systems will come
This is a requirement, not an option. The MVP has one backend (Cloudflare Artifacts). A Google shared drive follows immediately after. GitHub, SharePoint and others may follow. The core must not assume Git, Cloudflare storage or server-owned permissions.

### 2.1 Layers
| Layer | Holds | May depend on |
|---|---|---|
| Surfaces | MCP tools, web app | Core, plus two protocol libraries: `@modelcontextprotocol/server` and `zod` |
| Core | Bundle rules, page format, index and log generation, filing procedures, validation, authorisation entry point | The interfaces below, nothing else |
| Interfaces | Storage, permissions, identity, search, coordination (lock) | Nothing |
| Adapters | Artifacts now; Drive next | Vendor SDKs |

Surfaces never call a vendor SDK. Their only outside imports are the two protocol libraries above (MCP's own SDK and its schema language; decision D4). Cloudflare's `agents` package is a vendor SDK, so it stays in the host Worker. Core never imports a vendor SDK or a protocol library. The build check enforces these rules (`layers.json`), and adding a library to any list is a recorded decision.

### 2.2 Interfaces
| Interface | Operations | Artifacts adapter | Drive adapter (next) |
|---|---|---|---|
| Storage | listBundles, createBundle, read, list, applyChange, listChanges, getChange, revertChange, export (streamed, D56), cloneAccess (D57), selfTest (the doctor's test save, D66) | One repo per bundle; one commit per change | Drive pages plus change records, lock and rollback |
| Permissions | isMember(ctx), roleFor(ctx, scope), setRole(ctx, scope, email, role), removeMember(ctx, scope, member), listMembers(ctx, scope), sessionKey(ctx, connection?), renewSessionKey(ctx, member), setConnectionReach(ctx, connection, member, reach), connectionReaches(ctx, member), dropConnectionReach(ctx, connection), dropMemberConnections(ctx, member) | Our member registry (one Durable Object per install, strongly consistent); fully writable | Drive roles; may be read-only to us. Session keys and connection reach stay in our registry: they describe our sessions, not Drive's permissions (F12, D139) |
| Identity | signIn, principal, revoke, storageCredential(principal) | Cloudflare Access (email code); no per-user storage credential | Google; per-user token |
| Search | index(change), query(ctx, text, bundles), notes(ctx, bundle) (health-check's per-file facts, D103); reads: countRead, mostRead, optional counts (each path's reads since a day, for skills usage, D148); optional sources: index, files, format, query (raw/ text in passages, D126) | Our own rebuildable index | Drive full-text, or our index; native search keeps no notes, so core reads storage, and no sources, so none are searched |
| Coordination | withBundleLock(bundle, fn) | Durable Object per bundle | Same |
| Audit | record(ctx, entry), list(ctx, query) | Our member registry (append-only, same Durable Object) | Same (D50) |

A bundle has an optional `kind` (`BundleInfo.kind`, `NewBundle.kind`): absent for a memory bank, `"skills"` for the install's one skills bank. It is set when the bundle is created and never changes; storage keeps it and gives it back (D132). `ChangeKind` also has the skills bank's own kinds: `draft`, `review`, `publish`, `rollback` and `retire` (D135). The Settings interface (D75) keeps which bundle is the skills bank, under the key `skills_bank` (D146).

`ctx` is the caller's context, `{ principal, credential }`. Every Storage, Search and Permissions call takes it (decision D26). A backend with no identity of its own (Drive) acts as the caller with the credential, so it enforces its own access rules as well; the Artifacts adapter and our member registry use the principal and ignore the credential (null). `scope` is a bundle id or the whole install.

### 2.3 Contract rules
1. `applyChange` is all or nothing. How an adapter achieves it is its own business.
2. Revisions, change ids and member ids are opaque strings. Core never parses a commit hash or a file id.
3. Adapters declare capabilities (for example: manages members, native search, direct edits outside the app). Core and web app hide what is not supported.
4. Reads reflect current storage. Backends that allow edits outside our server (Drive) must be tolerated.
5. Bundle content is portable: plain Open Knowledge Format markdown, no backend-specific syntax inside pages.
6. One backend per installation for now. Bundle ids still carry the backend, so mixing stays possible.
7. A shared conformance test suite defines the contract. An in-memory adapter passes it from day one, so there are always two implementations.
8. Moving a bundle between backends uses export and import. History fidelity is not promised.

## 3. Decisions (4 December)
| Decision | Consequence |
|---|---|
| Customer owns the stack | Each customer installs into their own Cloudflare account |
| Artifacts is the only MVP memory store | Drive adapter starts immediately after |
| Web app is core, and edits | Replaces the exchange-only reader and approver for the MVP |
| App ships inside each install | 10xwiki.com is the front door (docs, installer, updates); it never serves customer content |
| Raw files may stay in Google Drive | The user's AI reads them with its own Drive connection; our server has no Drive integration in MVP |
| Visible and reversible is enough | No approvals, proposals or `propose` tool. One exception: in the skills bank an admin approves every published skill, because a skill steers every agent (docs/SKILLS-BANK.md, D132) |
| Meeting automation is a scheduled task in the user's AI | Runs as a person; up to about an hour's lag accepted |
| No service identity in MVP | No server-side model or agent |
| Personal bundle per user | One person's bundle. Company property, private like a work inbox: Exchange's rules for admin access apply (D37) |

## 4. Scope
**In:** sign-in, bundle discovery, guide, search, read, save, changes, undo, web app (section 7), member administration, manual export, installer and doctor check, scheduled meeting filing.
**Out:** Drive, GitHub and other adapters (interfaces only), approvals (except publishing a skill in the skills bank: docs/SKILLS-BANK.md, D132), comments, real-time co-editing, semantic search, health-check (added after the MVP: docs/HEALTH-CHECK.md), server-side agents, our own hosting.

## 5. Platform and identity
- TypeScript on Cloudflare Workers, Durable Objects, Workers KV and Artifacts. Workers Paid plan.
- Workers KV holds the OAuth server's state only: one namespace per install, bound as `OAUTH_KV` (clients, grants, tokens stored as hashes, grant data encrypted). It is required by the OAuth library and is eventually consistent, so it is never the source of membership or permissions.
- Cloudflare no longer labels Artifacts as beta (its docs, checked 15 December), but hasn't announced general availability (D154). The Worker binding reads but cannot write; writes are git pushes from the Worker. A push sends only the new objects (blobs, trees on the changed paths, the commit) in one receive-pack request, with no clone and no git library (D29, checked live 4 December). If a live check of this ever fails, the fallback is isomorphic-git in memory behind the same adapter. 1 GB per repo (repos created from 29 September 2026) and 128 MB Worker memory.
- Our server is the OAuth server to AI clients and the web app. Identity provider sits behind the identity interface; MVP uses Cloudflare Access with email one-time code.
- Recommended, to be proven: Access lets a person prove their email; our member registry decides what they get. Unknown email gets nothing. This avoids editing Cloudflare policy for each invite.
- Every request, and every token refresh, checks membership against the member registry, a strongly consistent store (a Durable Object), never KV. Removal therefore takes effect on the next request even while KV still holds a valid session; the removed person's sessions are then revoked.
- `isMember(ctx)` answers whether the caller belongs to the install at all; roles per bundle come from `roleFor`.
- Each member has a session key in the member registry, carried by every grant and checked on every request and refresh. Removal deletes it; "sign out everywhere" replaces it (F12, D89).
- An AI app connects only if the host it sends access to is on the install's allowed list (default `claude.ai`, `claude.com`, `chatgpt.com`; install admins change it, audited). Each connection carries a reach chosen after sign-in: which bundles it may read and which it may change. The skills bank is offered to read only, never to change, and not to Obsidian devices (D156). A connection's role in a bundle is the person's role capped by its reach (F3, F4, D89). The reach is kept in the member registry under the connection's id and read on every request, so a change applies to the app's next request without connecting again; a connection with no reach kept reaches nothing (D139). Only the person changes it, in the web app, never beyond their own role; install admins can disconnect anyone's connection but not change its reach. Each change is in the install's audit log (D140–D143).
- People see and end their own connections in the web app; install admins can for anyone.
- The installer is the first admin. The `INSTALL_ADMINS` setting seeds the member registry once, on an install that has never been seeded, when someone it lists first signs in, and is ignored after that. The registry is the only source of membership, so a removed admin cannot regain access through `INSTALL_ADMINS`, even if every member has been removed.
- Cloudflare Access "Managed OAuth" is not relied on (anthropics/claude-ai-mcp issue 410).
- Installing (S8, D62–D65): an installer page Parallel79 runs deploys the Worker into the customer's account with a token they make from a pre-filled link (used once, never kept), then sets up sign-in. An install deployed another way sets up sign-in on its own `/setup` page with the same kind of token. Only a token that can see that very Worker may set it up, and once it's set up only "Repair sign-in" (which keeps members and roles) may change it. Workers Paid and a Zero Trust organization (Free plan) are prerequisites, checked and explained in plain words.
- Running (S8, D66–D67): install admins have Admin → Health, which checks each part (sign-in settings, the sign-in provider, KV, Durable Objects, the member list, a storage test save, the last download, the version) and gives the fix for each. Install admins are told when a newer version exists, with the route to update; an update changes only code and look.
- Roles: viewer reads; contributor saves and undoes; admin also manages members and bundles.
- Install admins manage the install, its members and its bundles, but have no access to bundle content by default (D31). They reach a bundle's content only by giving someone a role on it (themselves included) or through the full export.
  - Shared bundles: every membership change shows in that bundle's change history, visible to its members, and in the install's audit log.
  - Personal bundles follow Exchange's rules for a work inbox (D37). An install admin may give any member a role on one, or export it. Each grant or export is recorded in the install's audit log, which install admins can read. The owner is not notified one by one; the bundle says so in its description instead. Changes made with that access appear in the bundle's history under the person who made them, like any change.
  - The install's audit log records membership changes, role grants, exports, changes to what a connection may reach (D143), and every skill published, rolled back or retired (D147). Like change history, it is visibility, not tamper-proof.
- Repo tokens never leave the Worker, except a short-lived read token an admin requests for export.

### Scheduled (unattended) connections
- A transcript is untrusted input; limits are enforced by the server.
- A separate connector address per automation profile, with an allow-list of bundles.
- The server sets `trigger` from the address used.
- Auto-save only to bundles mapped to the meeting series; anything else goes to the runner's personal bundle with a suggested split.
- One designated runner per meeting.

## 6. Write path
Same for AI and web app.
1. Authorise; validate format, base revisions, and that `source_id` is not already filed in the bundle.
2. Take the bundle lock.
3. Core builds the change set, including regenerated index and log.
4. `applyChange` with actor, on_behalf_of, trigger, time, source_id, summary, kind. The kind (save, sync, undo, remove, members, restore) is set by core; the summary is the caller's words, kept and shown but never parsed (D85).
5. Update the search index; release the lock.

Artifacts adapter: read the head tree through the binding; build only the new blobs, the trees on the changed paths and one commit with the metadata as trailers; push it naming the head it was built on. Git applies it only if the branch has not moved (compare-and-swap), so the lock is a lease and the push is the last guard (D30). If the branch moved, the change is rebuilt on the new head and base revisions are checked again; a page changed by both is refused as stale. A push that does not land leaves nothing behind. The change index and source_id lookup live in Durable Object SQLite, catch up from the repo before each use, and can be rebuilt from it. If step 5 fails after the push, the index is repaired from the repo.

Undo is a new change reverting an earlier one; refused if later changes touch the same pages. Sources the change added stay in raw/; a source it removed comes back. An undone source can be filed again: a raw/ copy identical to the one already filed is left out of the change, and a different one at the same path is refused (D36). Change history is visibility, not a tamper-proof audit.

Only core sets undo's options (paths to skip, edits to add in the same change); neither MCP nor the web app exposes them (D28).

## 7. Web app
- Browse and search bundles the person can access.
- View and edit pages in an editor that hides Markdown. Preserve frontmatter and links exactly.
- Create and delete pages.
- History and undo.
- Remove a filed source from raw/ (bundle admins; logged, undoable, kept in history; D36).
- The install's audit log (install admins).
- Connected apps: each person's AI apps, Obsidian devices and web sign-ins. They change what an app or device may reach, disconnect one, or sign out everywhere. Install admins see and disconnect anyone's, but don't change their reach (F4, D140, D142).
- Invite members (copy a link; install admins only), set roles, remove, create bundle (install admins; a creator who names themselves first admin can let their AI apps change it, ticked by default, D141). Bundle admins give roles to existing install members on shared bundles; only install admins give roles on personal ones (D49).
- Download everything, a one-hour read-only clone link per bundle, and restore a bundle from the zip into a new bundle (install admins; D56–D59).
- Admin → Health, the doctor (install admins; D66); the version in the footer and the update notice (install admins; D67); first-run sign-in setup at `/setup` (D65).
- The skills bank's screens under **Skills**: catalog, a skill, the editor, drafts, the review with its diff, history and health; Roll back and Retire with a confirm step (docs/SKILLS-BANK.md 6.9, D150).
- **Import a pack** under **Skills → Drafts**: a zip of skill folders, each skill a draft, all in one change; what's refused is listed (docs/SKILLS-BANK.md D-S12, D152).
- Works at phone width. Parallel79 style.
- Saves use section 6, including the stale-revision refusal, shown in plain words without losing the person's text.
- Every form that changes something checks its origin and a per-session token (D52). Buttons come from core's role table, which core also checks (D51).
- Page content is untrusted: sanitise rendered HTML.
- Not in MVP: co-editing, comments, approvals, chat. The skills bank's approval screens are the one exception (docs/SKILLS-BANK.md 6.9, D132).

## 7.1 Web security requirements
Page content is LLM-written from untrusted sources and may hold confidential knowledge.
- Render Markdown with no raw HTML and no scripts; sanitise the output.
- Block remote images (they can leak data through the address).
- External links open with `rel="noopener noreferrer"` after a "you are leaving this bundle" step.
- Strict content security policy: no inline script; scripts and connections only to the install's own origin.
- No content or tokens in logs or error reports. No shared caching of content between users.
- Every request is authorised on the server (section 11); the browser decides nothing.

## 8. Tool contract
| Tool | Input | Returns | Refuses |
|---|---|---|---|
| `list_bundles` | none | id, name, description, audience, owner, my role (within this connection's reach; where the reach lowers it, the text and note say so and give the person's own role, D129) | not signed in |
| `get_guide` | topic: conventions, sync, query, save, meeting, health-check | procedure text | unknown topic |
| `search` | query, bundles (optional) | bundle, path, title, snippet | no access |
| `search_sources` | query, bundles (optional), limit (optional, 1 to 20) | bundle, raw/ path, title, snippet (at most 400 characters, wrapped as unreviewed), passage n of m; bundles not searched; sources not yet searchable (docs/RAW-SEARCH.md 6.8, D125) | no access (a viewer, or a connection's reach leaves the bundle out, D124) |
| `read` | bundle, path | content, revision | no access, not found |
| `save` | bundle, changes[{path, content or delete, base_revision}], source_id, summary | change_id, new revisions | read-only, stale, bad format, duplicate source, outside allow-list, locked |
| `changes` | since, bundles (optional) | change records | no access |
| `undo` | bundle, change_id | new change_id | later edits conflict, read-only |
| `health_check` | bundle, codes (optional), path_prefix (optional) | counts and findings, most severe first, at most 200 (docs/HEALTH-CHECK.md 7, D103) | no access |
| `brief` | none | for the caller only: each bundle they can read (name, description, role, and their own role where the connection's reach lowers it (D129), page count, health-check errors where known) and the 10 pages changed last across them (path, title, when, by whom); then up to 3 pages read most in each over the last 30 days, paths only and never counts (docs/RAW-SEARCH.md 6.10, D128); text only, under about 2 KB, no page content (D119); a company skills line when the skills bank has published skills (D149) | not a member |
| `list_skills` | none | the company's published skills and agents (name, kind, version, use when, not for, owner), with a note that a skill never overrides the person or the save rules; open drafts' names and revisions for contributors and admins of the skills bank; why there's nothing when the connection wasn't given the bank (docs/SKILLS-BANK.md 6.6, D149) | not a member |
| `get_skill` | name, file (optional: references/<file>.md) | the published file exactly as approved, inside `<skill name version approved_by approved_at source>`; never a draft (D149) | not found (a draft, a retired or an unknown name, alike), not a member |
| `get_agent` | name, file (optional: references/<file>.md) | a published agent's file exactly as approved, inside `<agent name version approved_by approved_at source>`, with a note to fetch each skill it names with `get_skill`; nothing schedules or runs it (D151) | not found (a draft, a retired or an unknown name, alike; a skill's name says to call `get_skill`), not a member |
| `propose_skill` | name, files[{path, content}], summary, draft_revision | a draft of the skill (replacing any open draft), its warnings, and that an admin must approve it in the web app (D134, D149) | read-only, stale, bad format (each error) |

Member administration is in the web app only, so an AI cannot be talked into granting access. The same goes for what a connection may reach. Where a connection's reach, not the person's role, stops a save, the `read_only` refusal and the `list_bundles` note give a link to that connection's Allow page in the web app. The brief's line gives the Connected apps link. A link grants nothing: the signed-in person confirms on the page. No fields change (D76, D145).
Approving, sending back, rolling back and retiring a skill are in the web app only, for the skills bank's admins: no tool reaches them (D147).

- Multi-bundle: preview the split with each audience, then one `save` per bundle.
- `source_id`: `meeting:<calendar event id>:<instance start>`; `rec:<recorder>:<recording id>`; `doc:<Drive file id or content hash>`.

## 9. Sources and raw files
- A page filed from a Drive document stores the summary and a link.
- Links can break, change, or be closed to some teammates. Meeting transcripts and anything needed as evidence get a text copy under `raw/`, which is read-only after filing. Contributors and admins can search the text of raw/ with `search_sources`, for when the pages don't answer; viewers read raw/ by path only (D124, D125). A bundle admin can remove a filed source in the web app (never through MCP). The removal is a logged change that undo reverses, and the file stays in the bundle's history and in any clone or export of the history (D36).

## 10. Export
Artifacts is the only backend and nothing copies it elsewhere, so a copy must exist outside Cloudflare.
- MVP: manual only. An install admin uses "Download everything" (zip) in the web app; a one-hour, read-only clone link per bundle is also available. The app shows when the last download was, and reminds install admins after 7 days (D56–D59).
- The zip holds a folder per bundle (pages, raw/, index, log), `manifest.json` (each bundle's name, description, owner, personal flag, members and roles) and the install's audit log. A bundle restores from it into a new bundle, as one change; roles come back for people who are members of the target install (D58). The skills bank restores only when the install has none, with every skill as a draft and nothing published (D137, D147).
- Download everything covers every bundle, personal ones included, like an eDiscovery export of all mailboxes. Each download is recorded in the install's audit log, and the app says so: on the download page and in every personal bundle's description (D37).
- Agreed 4 December: manual for the pilot. The pilot is told plainly that they own the backup. (The storage was also in beta then; D154.) Do not tell customers their data is backed up.
- **Condition of the second install:** an automatic nightly zip to R2 in the customer's account (30 daily copies, admins only: pages, raw text, member list, change log), with a tested restore. It protects against Artifacts failing, not against losing the Cloudflare account, so the manual download stays.

## 11. Design rules
1. Pass a `principal` (type, id) into every call.
2. One authorisation function: caller, on_behalf_of, bundle, action; it asks the permissions interface. An agent gets the overlap. A connection's reach (`Principal.reach`) caps the caller's role the same way (D89). An action that changes nothing but needs more than a viewer (searching sources) checks the person's own role, and the connection's read reach (D124). The skills bank has its own three actions: `readSkills` (every install member, D133), `draftSkills` (contributors and admins, with own role and read reach, D134) and `publishSkills` (its admins, in the web app only). Only they work there, and they work nowhere else; every other action refuses it (D135).
3. Every change carries actor, on_behalf_of, trigger.
4. Lock behind the coordination interface.
5. `source_id` format fixed.
6. Core first; MCP and web are thin.
7. Procedures live in the server, served by `get_guide`.
8. Nothing vendor-specific above the adapter line.

## 12. Tests
| # | Test | Pass |
|---|---|---|
| A1 | Sign in from Claude web, Claude phone, ChatGPT | All connect |
| A2 | Worker commits 5 pages on a realistic bundle | Within limits, a few seconds |
| A3 | Racing saves; push killed midway | One refused; no partial state |
| A4 | Non-member and viewer attempt read, write, search | Refused |
| A5 | Export | Downloaded zip holds all current content, and a bundle restores from it into an empty install; clone token gives history |
| A6 | Non-technical person installs | Under 20 minutes, no help |
| A7 | Conformance suite on in-memory and Artifacts adapters | Both pass unchanged |
| A8 | Scheduled Claude task saves unattended, several runs | Works every run |
| A9 | Web edit while the AI saves the same page | Refused cleanly; no text lost |
| D1 | Drive: two users with different access | Each sees only theirs |
| D2 | Drive: stale save | Refused |
| D3 | Drive: save killed halfway | Recoverable |

D1 to D3 are throwaway code run during the MVP to check the interfaces fit Drive.

## 13. Open
- Copying backups outside Cloudflare (for example to Drive, once that adapter exists).
- Does the pilot accept the web app instead of Drive? Based on Shahed's reading of the conversation; **not yet confirmed**.
- ~~How does the installer create the Access setup without hand steps?~~ Through the Cloudflare API with a token the customer makes from our link (D62, D63, D65).
- Operations billed per save.
- How installs receive updates: through the installer's update page today (D67). One click needs a decision (D67).
- Who receives the changes digest.
