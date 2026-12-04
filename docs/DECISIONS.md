# Decisions

Newest last. Each entry: what, why, and what would change it.

## 2026-12-04 · S1 skeleton

### D1. npm workspaces, exact versions
npm workspaces, no pnpm or turbo. Every dependency pinned to an exact version.
**Why:** nothing extra to install for a customer's installer later; exact pins make an install reproducible.

### D2. Package layout follows spec 2.1
| Path | Layer | May import |
|---|---|---|
| `packages/interfaces` | Interfaces | nothing |
| `packages/core` | Core | `@10x-wiki/interfaces` |
| `packages/surfaces/mcp` | Surface | `@10x-wiki/core`, `@modelcontextprotocol/server`, `zod` |
| `packages/adapters/artifacts` | Adapter | `@10x-wiki/interfaces`, any vendor SDK |
| `apps/worker` | Host (not a layer) | anything |

The rules live in `layers.json`. `apps/worker` is the composition root for one install: it wires adapters into core and serves the surfaces over HTTP. It is the only place for Cloudflare runtime glue (the `agents` HTTP wrapper, bindings, Durable Object classes). Keep it thin.
The web app surface (`packages/surfaces/web`) arrives in S5. S3 added `packages/conformance` (its own layer, D22) and `packages/adapters/memory`.

### D3. "Vendor SDK" means anything not on the layer's allow-list
`scripts/check-layers.mjs` uses allow-lists, not a block-list of known SDKs, so a new SDK cannot slip in under an unexpected name. For core this also rules out `node:*` and `cloudflare:*` modules, which keeps core runtime-neutral (Workers today, anything later).
The check covers source imports (static, `export … from`, dynamic `import()`, `require`), relative paths that leave the package, and `package.json` dependencies. Any workspace package not assigned to a layer fails the check.
It runs first in `npm run build`, `npm run deploy` and CI.
**Changing an allow-list is a decision: record it here.**

### D4. Surfaces may import exactly two protocol libraries (approved 2026-12-04)
Spec 2.1 said surfaces may depend on core only. The MCP surface cannot speak MCP without a protocol library, so surfaces may also import `@modelcontextprotocol/server` (the MCP project's SDK, not Cloudflare's) and `zod` (its schema language). Subpaths of those two packages count as the same package. These are the only exceptions; anything else fails the build, including `agents` (Cloudflare's, stays in `apps/worker`), `@modelcontextprotocol/sdk`, `@modelcontextprotocol/client`, `@10x-wiki/interfaces`, adapters, `node:*` and `cloudflare:*`.
Core gets no such exception: it imports neither protocol library nor any vendor SDK.
The only other allowance is the test runner (`vitest`) in `*.test.ts` files, which never ship.
Spec 2.1 updated to match. `scripts/test/check-layers.test.ts` fails if the surfaces allow-list in `layers.json` changes from exactly these entries.
**Status:** approved by Shahed, 2026-12-04.

### D5. MCP hosting: stateless `createMcpHandler`, Streamable HTTP at `/mcp`
Per current Cloudflare docs (checked 2026-12-04): `McpAgent` is deprecated and feature-frozen; `createMcpHandler` from `agents/mcp/server` with `@modelcontextprotocol/server` v2 is recommended. It builds a fresh server per request and needs no Durable Object. SSE is deprecated; only Streamable HTTP is served.
Stateful data belongs behind our interfaces (Durable Objects via adapters), keyed by principal, not by MCP session.

### D6. `ping` needs no principal
`core.ping(version)` touches no bundle, so it is exempt from design rule 11.1. In S1 `/mcp` was open; from S2 it needs sign-in like every other tool (D15).

### D7. TypeScript 7.0.2; Vitest 4.1
TypeScript 7 (current stable) type-checks with `tsc -b` and project references. Vitest stays at 4.1.x. (S1's reason, `@cloudflare/vitest-pool-workers` needing Vitest 4, is gone: that package is deprecated, and its successor `@cloudflare/vitest-plugin` supports Vitest 4 and 5. Moving to 5 is optional.)

### D8. No account id or secrets in the repo
`wrangler.jsonc` has no `account_id`; wrangler deploys to the account you are logged in to. `.dev.vars*` and `.env` are ignored.

### D9. Deployed Worker
Name `10x-wiki`, on workers.dev in the logged-in account. From S2, `/mcp` needs sign-in. Delete with `npx wrangler delete --name 10x-wiki` from `apps/worker` if not wanted.

## 2026-12-04 · S2 sign-in

### D10. Identity interface shape
`signIn` is two calls, `signInUrl` and `completeSignIn`, because sign-in leaves for the provider and comes back. Also `principal(sessionRecord)`, `revoke(principal)` and `storageCredential(principal)`, as spec 2.2 lists. The Access adapter returns `null` for `storageCredential`; Drive will return the person's token.
`Principal` is `{ type: "person", id, email }`. For Access, `id` is the lower-cased email; core treats it as opaque.
`revoke` ends *our* sessions. The adapter cannot reach them, so the host hands it an `endSessions` function.

### D11. One Worker with `OAuthProvider`, not split roles
The library now recommends a separate authorization-server Worker and resource Worker joined by a service binding. One install is one Worker, so we use the combined `OAuthProvider`, which the library still fully supports. **Revisit if** the web app (S5) needs its own resource.

### D12. OAuth state in Workers KV; membership never from KV (approved 2026-12-04)
The OAuth library requires a KV namespace, `OAUTH_KV`. It lives in the customer's account, and wrangler creates it on first deploy, so no id is in the repo. Spec 5 now lists Workers KV.
KV is eventually consistent: a revoked grant can stay visible at other locations for about a minute. So every request and every token refresh also checks membership against a strongly consistent source, the member registry (D19). Removal takes effect on the next request even while KV still shows a valid session.
Test: `a removed member is refused on every request even while KV still holds a valid session` uses a Worker whose revocation never reaches KV, so the grant stays in KV, and shows that requests and refresh are refused anyway. Deleting core's membership check makes it fail (checked by mutation).
**Status:** approved by Shahed, 2026-12-04.

### D13. `isMember`, and `INSTALL_ADMINS` only seeds a new install (approved 2026-12-04)
`Permissions.isMember(principal)` stays, and spec 2.2 now lists it: it answers whether someone belongs to the install at all, before any bundle role.
The member registry is the only source of membership. `INSTALL_ADMINS` (a Worker secret; the installer is the first admin, spec 5) seeds the registry once, on an install that has never been seeded, and is ignored after that. Seeding happens when someone `INSTALL_ADMINS` lists first proves their email, not on any sign-in attempt, so a typo cannot lock in the wrong people. A `seeded` flag is set at that moment and never cleared. So:
- a removed admin cannot regain access through `INSTALL_ADMINS`, even if it still lists them;
- even when every member has been removed, `INSTALL_ADMINS` does not re-seed;
- changing `INSTALL_ADMINS` after seeding adds nobody;
- while `INSTALL_ADMINS` is empty, nobody gets in and the install stays unseeded.
Each has a test in `apps/worker/src/worker.test.ts` ("INSTALL_ADMINS only seeds a never-seeded install"). Making the registry re-seed fails three of them (checked by mutation).
This was a stopgap until S3; it now runs on the minimal registry of D19 instead of the secret, and S3 keeps the rule.
**Status:** approved by Shahed, 2026-12-04.

### D14. Membership is re-checked on every request and every refresh
Core's `authenticate` runs on every `/mcp` request; someone no longer a member is refused, and all their grants are revoked at once. Token refresh runs the same check and refuses with `invalid_grant`, which makes the library revoke that grant. Both read the registry (D19), not KV.

### D15. Scopes, consent and lifetimes
- One scope, `wiki`, required by `/mcp`; `offline_access` allowed. Roles (S3) do the real authorisation.
- A consent page on every connection, as MCP's guidance requires for dynamically registered clients. Remembered consent can come later.
- Access token one hour; refresh tokens rotate; grant 30 days fixed (library defaults). Scheduled meeting filing (S9) runs unattended and may need a sliding lifetime (`refreshTokenIdleTTL`); decide there.
- Both Client ID Metadata Documents (Claude, newer clients) and dynamic registration (ChatGPT, older clients) are on. CIMD needs the `global_fetch_strictly_public` compatibility flag.

### D16. No email in KV key names or logs
Grant user ids are SHA-256 of the email; the email exists only inside the encrypted grant props. Logs carry event names and failure codes only.

### D17. The OAuth issuer and resource come from the request's origin
One `OAuthProvider` per hostname, built on first request. A token issued on one hostname is never accepted on another (tested). This avoids an install-specific setting for the public URL. Cloudflare routes only our hostnames to the Worker, so the origin cannot be chosen by a caller.

### D18. Test runner for Worker tests: `@cloudflare/vitest-plugin`
`@cloudflare/vitest-pool-workers` is deprecated in favour of `@cloudflare/vitest-plugin` 1.10.3. Worker tests run inside workerd with a local `OAUTH_KV`, so the real OAuth library is tested end to end. The identity provider is faked there; the Access adapter has its own tests in Node with real signed tokens.

### D19. Minimal member registry in a Durable Object, pulled forward from S3 (chosen 2026-12-04)
To meet D12 and D13 in S2, membership moved from the `INSTALL_ADMINS` secret into one Durable Object per install with SQLite storage (`packages/adapters/member-registry`). A secret change is not strongly consistent: it ships as a new Worker version that reaches locations within seconds, not atomically.
- Holds members only (email, when and by whom added) and the `seeded` flag. `isMember` and the seeding run synchronously inside the object, so a check cannot interleave with a removal.
- `removeMember` exists for tests now and the web app's member admin (S6). There is no way to remove someone on a live install before S6.
- S3 grew this same object into the full registry (D23).
- Declared with wrangler's `exports` (`storage: "sqlite"`), not `migrations`; the two cannot be mixed and moving to `exports` is one-way, so starting there avoids a later migration.
- Cost: one Durable Object call per request, a few to tens of milliseconds depending on distance from the object.

## 2026-12-04 · S3 interfaces, in-memory adapter, conformance

### D20. Interface shapes (spec 2.2, 2.3)
- **Scopes:** Permissions has two: `INSTALL` (who belongs at all; install roles `member` and `admin`) and a bundle id (roles `viewer`, `contributor`, `admin`, spec 5). Setting a bundle role for someone new also makes them an install member (an invite). Removing someone from `INSTALL` removes them from every bundle.
- **Call context:** Storage and Search calls take `{ principal, credential }`; from D26, Permissions calls do too. The context carries the principal plus the per-user credential Drive needs. Artifacts passes `null`.
- **Edits:** a change is `{ edits, meta }`. Each edit is a write (base revision `null` means "must not exist yet") or a delete. Deleted pages get revision `null`.
- **Opaque ids (rule 2):** core only compares ids for equality. Memory uses counters, the registry uses random UUIDs, and the suite checks that a member id is not the email.
- **Text only:** Storage keeps content byte for byte and never parses markdown. Search is handed titles by core.
- **Capabilities (rule 3):** `Storage` declares `externalEdits` and `createsBundles`, `Permissions` declares `managesMembers`, and `Search` declares `native`.
- **Not in the spec's operation list:** `import` (rule 8, test A5). It is left for S7 and is not in the interface yet.

### D21. One adapter error, checked by code
Adapters throw only `AdapterError` with a code: `not_found`, `stale`, `conflict`, `already_undone`, `invalid`, `unsupported`, `locked` or `unavailable`. `stale` and `conflict` also name the paths involved. Core tells them apart with `isAdapterError(e, code)`, which checks `name` and `code` rather than the class, because a class does not survive a Durable Object RPC call. Anything else thrown is a bug.

### D22. The conformance suite is its own package and layer
`packages/conformance` exports `storageConformance`, `permissionsConformance`, `searchConformance` and `coordinationConformance(name, factory)`. Every adapter's tests call them with a factory that returns a fresh, empty adapter.
- **Layers:** `layers.json` has a new layer, `conformance`, which may import only `@10x-wiki/interfaces` and `vitest`. `@10x-wiki/conformance` joins `testOnlyImports`, so adapters may use it in `*.test.ts` files only. No shipped code imports it.
- **Optional storage hooks:**
  - `failNextWriteAfter(n)` makes the next write die part-way, to test all or nothing.
  - `editOutside(bundle, path, content)` edits a page the way someone outside the app would (rule 4).

  Without a hook, its tests are skipped and show as skipped. The in-memory adapter has both. The Artifacts adapter must provide `failNextWriteAfter` (test A3).
- **Checked by mutation:** breaking the in-memory adapter in five ways each fails the suite:
  - writing in place instead of copy-then-swap: 2 failures;
  - no stale check: 4;
  - undo ignoring later edits: 2;
  - removal from the install leaving bundle roles: 2;
  - search returning other bundles: 1.

### D23. The member registry is now the full Permissions adapter
The Durable Object from D19 now holds:
- `members`, with an opaque `id` and an `install_role`;
- `bundle_roles`;
- the `seeded` flag.

It implements the whole Permissions interface and passes the same permissions suite as the in-memory adapter, inside workerd, against real SQLite (`apps/worker/src/registry.test.ts`).
- **Upgrade in place:** an S2-shaped table is upgraded when the object starts (`ALTER TABLE`, then fill in ids). People seeded from `INSTALL_ADMINS` become install admins. This is tested, including running the upgrade twice.
- **Seeding:** `INSTALL_ADMINS` seeds install admins, and the rules of D13 are unchanged. The worker tests still pass, and now remove people by member id, as the web app will.
- **Errors over RPC:** the object returns result objects, and the wrapper turns them into `AdapterError` (D21).

### D24. Undo semantics
`revertChange` writes a new change that restores every page the target touched to its content before the target, with new revisions. It is refused with `conflict`, naming the paths, if any of those pages' current revision differs from the target's after revision. That includes edits made outside the app. It is refused with `already_undone` if the change was already reverted. The undone change's record gets `revertedBy`, so a source id can be filed again (spec 6). Later changes to other pages do not block an undo.

### D25. Adapters store; core decides
Policy stays out of adapters:
- who may change members (admins only);
- never leaving an install or bundle without an admin;
- the duplicate-source check;
- the allow-list for scheduled connections.

Core enforces these through the single authorisation function (spec 11.2), arriving with the tools (S4) and member admin (S6).

### D26. Every Permissions call carries the caller's context (approved 2026-12-04)
Permissions methods now take a `CallContext`, `{ principal, credential }`, first, the same type Storage and Search take (`StorageContext` is now an alias of it):
`isMember(ctx)`, `roleFor(ctx, scope)`, `setRole(ctx, scope, email, role)`, `removeMember(ctx, scope, member)`, `listMembers(ctx, scope)`. `MemberChange { by }` is gone; who made a change is `ctx.principal`.
**Why:** a Google shared drive can only be asked or changed as someone, and spec 3 rules out a service identity, so the Drive adapter must act as the caller (DRIVE-FIT flag 1). As written, `listMembers`, `setRole` and `removeMember` had no caller at all. A side benefit: Drive enforces its own rules (only organizers add members) on top of core's check.
- Core builds the context with `identity.storageCredential(principal)` (`callContext` in `packages/core/src/session.ts`). Access returns `null`. A core test checks that `isMember` receives the identity's credential.
- The member registry and the in-memory adapter use the principal and ignore the credential. The registry records `ctx.principal.id` as who added a member.
- The permissions suite takes an optional `contextFor(email)` so a Drive harness can call with real tokens; by default the credential is `null`.
- Spec 2.2 and 5 updated to the new signatures.
**Status:** approved by Shahed, 2026-12-04.

### D27. Gate A1 accepted on Claude web (2026-12-04)
Shahed connected Claude web to the pilot install: consent, Access email code, then `whoami` returned the signed-in email. That also proved that Access accepts an "Everyone" policy with one-time PIN and that its id_token `aud` is our client id. Shahed accepted A1 as passed on this evidence. Claude on a phone, ChatGPT and a live revocation check were not run; they are listed in `docs/IDENTITY.md` to do when convenient.
Found on the way: the consent page's CSP `form-action 'self'` made Chrome block the redirect to Access after Continue (Chrome applies form-action to redirects after a form submission). The consent page now allows exactly our origin, the identity provider's sign-in origin and the client's redirect origin. Every test sign-in now checks its redirect against the page's own policy; with the old policy, 26 tests fail.
**Status:** accepted by Shahed, 2026-12-04.

### D28. Undo takes options: skip some paths, add edits in the same change (S4, needs approval)
**What changed:** `Storage.revertChange(ctx, bundle, change, meta, options?)` takes optional `RevertOptions`:
- `skip`: paths neither restored nor allowed to block the undo;
- `alsoApply(restored)`: returns extra edits, which are applied in the same change and checked like any other.

The interface also gains `RestoredPage { path, content | null }`.

**Why:** every change rewrites `memory/index.md` and `memory/log.md` (spec 6). Under D24, the next change to anything would block undo of every earlier change, and undo could never write its own log line.

**How core uses it:**
- Core skips the generated pages and `raw/`. Sources stay filed (spec 6: raw/ is read-only once filed).
- `alsoApply` writes the patched index and the undo's log line in the same commit. So an undo is still one change, all or nothing.

**Conformance:** the storage suite gains four tests under "undo, with options (D28)":
- skipped paths neither restore nor block;
- added edits land in the same change, built from the pages as the undo leaves them;
- a stale added edit is refused, and nothing is applied;
- an added edit to a page the undo restores is refused.

The S3 tests are unchanged. Both adapters, memory and Artifacts, pass them.

**Status:** approved by Shahed, 2026-12-04, on these terms: only core sets `skip` and `alsoApply`; neither is exposed through MCP or the web app. (MCP `undo` takes only `bundle` and `change_id`.) Two follow-ups were asked for with it, an admin-only removal of a filed raw/ document and a test of re-filing an undone source while its raw/ file still exists. Not built yet: they change spec 9 and current behaviour, so questions went to Shahed first.

### D29. Writes are a thin git push, without a clone or isomorphic-git (S4, needs approval)
Spec 5 says writes use isomorphic-git in memory. Spec 6 says "shallow clone, apply, one commit … push". The adapter does neither.

**How a write works instead:**
- It reads the head tree through the binding, as it does for every read.
- It hashes only the new blobs, the trees on the changed paths and the commit. SHA-1 comes from Web Crypto.
- It packs them undeltified, deflated with `CompressionStream`.
- It POSTs one git receive-pack v1 request to the repo's remote, with a short-lived write token.

**What stays as the spec says:** the outcome. One commit per change, with metadata as trailers, pushed to the repo; a rejected push is a refusal.

**Why:**
- A clone downloads and inflates the whole bundle in a 128 MB Worker on every save. A thin push sends about what changed: 28 KB for a 5-page save on a 1,000-page bundle, and 76 KB on 5,000 pages (A2).
- A clone or fetch is also a billed operation (DOC-CHECK item 5). With a thin push, a save is 1 push plus binding reads, about 1.4 operations (A2).
- No git library is needed. The pack writer is about 200 lines (`packages/adapters/artifacts/src/git.ts`).
- `git.test.ts` checks it against real git, in 7 tests:
  - object ids match `git hash-object`;
  - `git fsck --strict` is clean;
  - a push creates the branch;
  - a push sends only new objects;
  - a push is refused as stale when the ref has moved;
  - a push that would create an existing branch is refused;
  - a killed upload leaves the ref unchanged.

**Risk:** the local simulator runs real git. The live service has not yet seen one of these pushes. Two things are unconfirmed there: a POST without the usual GET `info/refs` first, and whether an upload killed midway is all or nothing. These are the first live checks.

**Status:** approved by Shahed, 2026-12-04, on condition that four checks pass live on Artifacts before further work, and that any failure means switching to isomorphic-git. All four passed the same day (D35). Spec 5 and 6 updated.

### D30. The bundle lock is a lease. The push is the last guard
`BundleLock` is one Durable Object per bundle. It keeps a FIFO queue and gives out a lease (default 60 s, waits up to 10 s). The save itself runs in the Worker, not inside the object, because a Durable Object does not hold its input gates across an outbound fetch (DOC-CHECK item 4).

If a lease expires mid-save, correctness still holds. Every push names the head it was built on (`old new refs/heads/main`), so git applies it only if the branch has not moved: a compare-and-swap.

**Handling a push that does not land:** the adapter re-reads the head.
- Head is our commit: the push landed.
- Head is unchanged: nothing applied, refused as `unavailable`.
- Head has moved: the save is rebuilt on the new head and tried again, up to 3 attempts. Base revisions are re-checked each time, so the same page edited from both sides comes back `stale`.

`artifacts.test.ts` races two saves with no lock at all:
- one page from the same base: one lands, the other is stale, and nothing partial is left;
- different pages: both land.

### D31. An install admin has no access to bundle content
Spec 5 gives install admins the install, its members and its bundles to administer. It does not give them the content. `authorise` uses the bundle role only. An install admin who is not a member of a bundle is refused `no_access` for read, write and search, the same as anyone else. The refusal does not say whether the bundle exists.

An agent acting for a person gets the overlap of its own role and the person's role, the lower of the two (spec 11.2).

**Status:** approved by Shahed, 2026-12-04, with two additions not yet built (not built yet: they conflict with the spec and with built text, so questions went to Shahed first): an admin adding themselves to a bundle must appear in that bundle's change history, and the install admin's full export covers every bundle, personal ones included, is logged, and the app says so.

### D32. How the Artifacts adapter maps the Storage interface
- **Bundle:** one repo, named `b-<16 hex>`. Bundle id `artifacts:b-…`. The bundle details are JSON in the repo description (`{v:1, name, description, audience, owner, personal, createdAt}`), so `listBundles` is one `list()` call per 200 repos.
- **Revision:** the page's git blob id. Change id: the commit hash.
- **Undo:** a page's revision stays the same if a later change writes the same bytes back (A→B→A). So undo also asks the change index whether a later change touched any of the paths (`touchedAfter`), so it cannot miss that A→B→A case.
- **Change record:** the commit, with trailers `10x-Actor`, `10x-On-Behalf-Of`, `10x-Trigger`, `10x-Time`, `10x-Source-Id`, `10x-Summary` and `10x-Reverts`. Values that could break a trailer are written as JSON strings.
- **Change index:** one `ChangeIndex` Durable Object per bundle, holding a SQLite cache of the history, including the source-id lookup.
  - The index is not the record: before each use it catches up from the repo head.
  - If it does not recognise the history, it rebuilds from scratch.
  - So a Worker that dies after its push loses nothing (tested).
- **Namespace:** the Artifacts namespace is `10x-wiki`.

### D33. Write path details in core (spec 6)
**Pages**
- Pages live under `memory/`; sources under `raw/`. Both are checked against the 10x Brain page format:
  - required frontmatter: type, title, description of at most 200 characters, sources, origin, and generated;
  - a source cited from `raw/` must exist in the bundle or in the same change.
- Limits: a page is at most 256 KB, a source at most 5 MB, and a change at most 100 pages and 20 MB.

**Generated pages**
- `memory/index.md` and `memory/log.md` are generated, in the `brain_index.py` format.
- They are patched, not rebuilt from every page:
  - the index is re-read and its entries changed;
  - the log gets one line at the top.
- If the index is missing, or was not written by us, it is rebuilt from the pages.

**Other rules**
- Search indexes `memory/` pages only. Each `SearchIndex` Durable Object holds one bundle's FTS5 index, and queries fan out per bundle.
- A member's personal bundle is created on their first `list_bundles`, under a lock. A non-member is refused `not_a_member` and gets nothing created.
- MCP calls are recorded with trigger `ai`.

### D34. S4 checked live from Claude (2026-12-04)
Version `62897aef` was deployed, and the spec 8 tools were run from Claude against the pilot install:
- `list_bundles` created the personal bundle on the real Artifacts service.
- `save` wrote one page as commit `85b8293`, with the index and log rewritten.
- `read` returned the page, `search` found it, and `changes` listed the commit.
- `undo` wrote commit `95fc42a`. Afterwards, the page reads as not found, search returns nothing, the index is empty again, and the two changes link to each other.

This settles three live questions from D29 and D32:
- Artifacts accepts the thin push (a POST without a GET `info/refs` first).
- A read right after a push sees the new commit.
- The `10x-wiki` namespace needed no setup, and the bundle details fit in the repo description.

**Still unproven live:** whether a push killed midway is all or nothing. It is proven on the local simulator only.

A Claude chat that connected before a deploy keeps its old tool list. Reconnecting the connector reloads it.

### D35. D29 checked live on Artifacts (2026-12-04)
These checks ran against the real service, on a scratch repo `check-d29-…` in the `10x-wiki` namespace, which was deleted afterwards. The script is `scripts/artifacts-live-check.ts`.

| Check | Result |
|---|---|
| 1. Push with no GET `info/refs` first | Pass: one POST, branch created |
| 2. Upload killed midway | Pass, 5 of 5: cut at 10%, 50% and 95% with a content-length body, and at 50% and 95% chunked, on a 1.8 MB pack. Each time the branch was unchanged 3 s later, and a normal push afterwards landed |
| 3. Two racing pushes from the same head | Pass, 5 of 5 rounds: one `ok`, the other refused `ng refs/heads/main stale ref`, and the branch is the winner |
| 4. Fresh clone, `git fsck --strict --full` | Pass: clean. The history is exactly the 2 base commits plus the 5 race winners. No killed or losing commit is reachable |

The live personal bundle written by the deployed Worker (D34) was also cloned and passed `git fsck --strict --full`, with its trailers intact.

The stay on the thin push stands; no switch to isomorphic-git is needed.

### D36. Removing a filed source, and filing an undone source again (D28 follow-ups, 2026-12-04)
**Removing a source:** `core.removeSource(principal, bundle, path, acting)` removes one file from raw/ (spec 9 exception, approved by Shahed).
- **Who:** bundle admins only. An install admin needs a role on the bundle like anyone else (D31).
- **Where:** core and the web app, never MCP, for the same reason as member admin (spec 8). The MCP tool list and `undo`'s input (bundle and change_id only) are checked by a test.
- **What happens:** one change that deletes the file and adds a log line, such as "remove raw/call.md: source removed, still cited by 1 page". Pages that cite it are listed, not blocked.
- **What it tells the admin:** the file stays in the bundle's history and in any clone or export of the history.
- **Undo:** puts the file back (Shahed, 2026-12-04). Undo restores a raw/ file the change removed, and still keeps any raw/ file the change added.

**Filing an undone source again (spec 6):** undo keeps sources, so the raw/ file is still there when a sync is filed again. Before, re-sending it was refused because the file already exists.
- Now a raw/ copy byte-identical to the filed one is left out of the change, and the log still links the source.
- A different copy at the same path is refused, naming the path: file it under a new name.
- A re-filing with no pages is refused.
- The sync guide says so.

Tested on both adapters (`apps/worker/src/wiki.test.ts`, "raw/ sources: re-filing and removal (D36)").

### D37. Personal bundles follow Exchange's rules for a work inbox (2026-12-04)
Shahed: a personal bundle is the company's property, like a work inbox, and admin access to it follows how Exchange treats a personal mailbox. How Exchange Online works, from Microsoft's documentation:

| Exchange | 10x Wiki |
|---|---|
| Admins have no access to mailbox content by default; it takes an explicit Full Access grant, or an eDiscovery search | An install admin has no access to any bundle by default (D31). A personal bundle is reached only by a role grant or the full export |
| Granting Full Access is logged in the admin audit log ("Added delegate mailbox permissions"), on by default. The mailbox owner is not notified | An install admin may give any member, themselves included, a role on a personal bundle. Each grant is recorded in the install's audit log, which install admins can read. The owner is not notified one by one |
| Actions taken with that access are audited as the delegate's | Changes made with that access are in the bundle's history under the person who made them, as for any change |
| eDiscovery searches and exports cover every mailbox and are recorded in the audit log | "Download everything" covers every bundle, personal ones included, and each download is recorded in the install's audit log |
| Exchange itself shows the owner nothing; companies say it in their policies | Shahed's rule: the app says so. Every personal bundle's description now reads: "Your own notes. Other members can't see them. Like a work inbox, it belongs to the company: an install admin can give someone access or download it, and each time is recorded in the install's audit log." The audience reads "You, and anyone an install admin gives access" |

**Shared bundles:** Shahed's D31 rule stands. An admin adding themselves shows in that bundle's change history, visible to its members. Every other membership change on the bundle shows there too (my recommendation, not objected to), and is also recorded in the install's audit log.

**Not copied from Exchange:**
- Exchange gives eDiscovery its own role, which even a global admin must be given. Here the install admin role covers export: the install is small, and every export is recorded.
- Exchange keeps audit records for 90 days (E3) or a year (E5). Here the audit log is kept for the life of the install. Like change history, it is visibility, not tamper-proof (spec 6).

**Built now:**
- The personal bundle wording. Core shows it for every personal bundle, so bundles created earlier, yours included, show the new text.
- The no-access default (D31).

**Built with the actions that need them:**
- The audit log and the role grant on personal bundles, in member admin (S6).
- The export record, in export (S7).

Until then neither action exists, so nothing goes unrecorded. Spec 3, 5, 7, 9 and 10 updated.

User-guide text: `docs/user-guide/personal-bundles-and-privacy.md`.

Sources: [Audit log activities](https://learn.microsoft.com/en-us/purview/audit-log-activities); [Manage mailbox auditing](https://learn.microsoft.com/en-us/purview/audit-mailboxes); [Permissions in Exchange Online](https://learn.microsoft.com/en-us/exchange/permissions-exo/permissions-exo); [Export search results in eDiscovery](https://learn.microsoft.com/en-us/purview/edisc-search-export).
