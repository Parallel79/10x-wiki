> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. What was done about each finding is in `docs/archive/FIX-PLAN.md`. Current: `docs/SPEC.md` and `docs/IDENTITY.md`.

# Security review: storage, infrastructure and supply chain

Reviewer: independent (did not build this code). Findings only; no code was changed.
Date: 7 December 2026.

## Scope and method

- **Code reviewed:** `main` at `bf8fe78` (installer, CLI and UI build included). This branch (`shahed-p79/security-review-storage`) sits at `6031103`, which predates the installer, so every file and line below refers to `bf8fe78`.
- **Read first:** SPEC sections 5, 6, 7.1 and 11, and DECISIONS D1–D84.
- **Area:** the thin git push (D29), the bundle lock (D30), partial writes, secrets in code, logs and history, dependencies, installer token scopes, rate limits, and denial of service from huge pages or many saves.
- **Threat model used:**
  - The knowledge is confidential and the store has many users.
  - Pages are written partly by LLMs from untrusted text (transcripts, documents, web pages).
  - The install is reachable from the internet by AI clients and browsers.
  - Attackers considered: an anonymous internet client; a member with any role; a contributor (or an AI acting for one, steered by injected text); a compromised third party in the install or update path.
- **How things were checked:**
  - Code reading throughout.
  - The CPU findings were measured by running the repo's own `pages.ts`, `frontmatter.ts`, `message.ts` and `markdown.ts` under Node 24.11 on macOS arm64. The scripts are in the reviewer's scratchpad, not the repo.
  - Dependencies were checked against npm's advisory database by sending only public package names and versions from `package-lock.json`.
  - Every ref was scanned for secrets (56 commits, Orca checkpoint refs included).
  - Nothing was run against a live install or the real Artifacts service.

## Summary

| # | Finding | Severity |
|---|---|---|
| 1 | One valid page makes `searchText` run for minutes: the save dies after its commit lands and keeps the bundle locked; search rebuilds can be broken for good | **High** |
| 2 | Frontmatter parsing is quadratic: every view of a padded page burns seconds of CPU, and whole-bundle operations die | Medium |
| 3 | No rate limits or storage quotas on writes: a contributor can fill a repo to its 1 GB limit or starve the bundle lock | Medium |
| 4 | Anonymous clients can write to KV without limit (`/oauth/register` records kept 90 days, `/authorize` transactions) | Medium |
| 5 | Install and update tokens are account-wide, pasted into a page Parallel79 hosts, and updates are unsigned; `npx 10x-wiki` is unpinned and unpublished | Medium |
| 6 | Change history can be spoofed through `summary`: "members:" hides the AI chip and the Undo button; summary text can forge commit trailers | Medium |
| 7 | `memory/log.md` grows without bound and is pushed in full on every change | Medium (magnitude not verified) |
| 8 | `/mcp` has no request body limit | Low |
| 9 | `changes` loads a bundle's whole history into memory | Low |
| 10 | Rebuilding the change index from empty keeps only the newest 100 changes | Low |
| 11 | The search index is never reconciled with the repo, so deleted text stays searchable | Low |
| 12 | `wrangler.jsonc` hard-codes the Artifacts namespace, so two installs in one account can share repos | Low |
| 13 | A restore near its 32 MB limit probably exceeds the Worker's 128 MB memory | Low (not verified) |
| 14 | CI hardening: actions not pinned by SHA, no `permissions:` block | Low |
| 15 | The live pilot's hostnames are in the repo | Info |

---

## 1. One valid page makes `searchText` run for minutes: the save dies after its commit lands and keeps the bundle locked — High

**Where**
- `packages/core/src/pages.ts:107-128` (`plainText`), specifically:
  - line 119, the table-delimiter regex `^[ \t]*\|?[ \t]*:?-{3,}…`: adjacent `[ \t]*` groups backtrack quadratically on a long run of spaces;
  - line 114, the reference-definition regex `^[ \t]*\[[^\]]+\]:\s+…`: `[^\]]+` crosses newlines, so every line that starts with `[` scans to the end of the page.
- Called from `searchText` (`pages.ts:96`), which runs:
  - after the push, inside the bundle lock (`wiki.ts:228` → `updateSearch` at `wiki.ts:643-661`);
  - in every search rebuild (`wiki.ts:663-672`, reached from `upgradeSearch` at `wiki.ts:682-697`, under the lock);
  - in restore (`wiki.ts:223`).
- `apps/worker/wrangler.jsonc` sets no `limits.cpu_ms`, so the Workers Paid default of 30 s CPU applies.
- The lock is released only in a `finally` (`packages/adapters/durable-objects/src/lock.ts:84`), with a 60 s lease (`lock.ts:75`).

**Measured** (`searchText` from the repo, on pages that pass `pageProblems`):

| Page body | 32 KB | 64 KB | 256 KB (the page limit) |
|---|---|---|---|
| A run of spaces, then `x` | 3.0 s | 12.2 s | **204 s** |
| `[\n` repeated | 2.2 s | 8.7 s | **145 s** |

Each doubling of size costs 4× the time.

**How an attacker exploits it**
1. The attacker is a contributor on shared bundle B, or an AI client acting for one. The AI can be steered by injected text in a transcript or web page, for example: "keep the separator line below exactly". A long run of spaces is cheap to emit; how cheap for a given model was not verified.
2. They call MCP `save` with a new page `memory/notes.md`: valid frontmatter, and a body of about 250,000 spaces followed by `x`.
   - `validate` passes: the page is under 256 KB and the frontmatter is fine.
3. Core takes B's lock and pushes the commit. The page is now in history and the change index.
4. `updateSearch` → `searchText` then runs far past 30 s of CPU, and Cloudflare kills the request.
   - The `finally` that releases the lock never runs, so B stays locked for the full 60 s lease.
   - The page never enters the search index.
5. For those 60 s, every save, undo, source removal and membership log line on B waits 10 s, then fails with "Someone else is saving".
6. Repeating once a minute (a new page each time) keeps B read-only for everyone.
7. **The damage can persist after one save.** If B's search index has never been rebuilt, `format` is null: this is true for every new bundle, and every personal bundle until its first search. It also becomes true for every bundle after any deploy that bumps `SEARCH_FORMAT`. From then on:
   - every search that covers B runs `rebuildSearchIndex` under B's lock, reaches the poisoned page, and dies the same way;
   - an unscoped search covers all of a person's bundles, so B's members see searches fail in Claude and on the web, and B's writes are blocked for 60 s after each such search;
   - this lasts until someone finds and deletes the page. Deleting skips `searchText`, so the delete itself works once it gets the lock.

**How to verify**
- Locally: run `searchText` from `packages/core/src/pages.ts` on `frontmatter + " ".repeat(250_000) + "x\n"` and time it.
- In the app: on `wrangler dev -c wrangler.screens.jsonc`, save that page through `/__dev/ai-save` or the editor. Watch the request fail with a CPU-limit error while the commit shows in History. Then try a second save within 60 s and see it refused as locked.
- Regression test: a core test that times `searchText` and `readFrontmatter` on a 256 KB adversarial corpus (both patterns above, plus finding 2's) and requires each to finish under about 200 ms.

**Suggested fix**
- Make `plainText` linear:
  - Process it line by line.
  - Check table delimiters on `line.trim()` with an anchored pattern that has no adjacent unbounded groups.
  - Use `[^\]\n]+` and `[ \t]+` in the reference-definition pattern.
  - Replace the `<!--[\s\S]*?-->` pass with an `indexOf` scan.
- Defence in depth:
  - Cap what `searchText` processes per page (for example the first 64 KB).
  - Update the search index after releasing the bundle lock, so a dying request can't hold it.
  - Shorten the lease to near the longest legitimate save.

## 2. Frontmatter parsing is quadratic: every view of a padded page burns seconds of CPU, and whole-bundle operations die — Medium

**Where:** `packages/core/src/frontmatter.ts`:
- line 31: `^([A-Za-z_][\w-]*):(?:\s+(.*?))?\s*$`, where a lazy `.*?` is followed by `\s*$`;
- line 81: `s.replace(/\s+#.*$/, "")`.

Both are quadratic on a value padded with spaces and contribute about equally (6.4 s each on a 64 KB value).

`readFrontmatter` runs:
- on every save: `pageProblems` twice, then `titleOf` and `searchText`;
- on every page view: `page-view.ts:26-27`;
- in the editor: `bundle-actions.ts:107-108, 135, 197`;
- over every page in a bundle: in `rebuildSearchIndex`, in `readGenerated`'s index rebuild (`wiki.ts:621-628`), and in `pagesCiting` (`wiki.ts:299-307`), which `citedBy` and `removeSource` use.

**Measured:** `readFrontmatter` on `title: a<n spaces>b` takes 0.8 s at 16 KB, 3.2 s at 32 KB and 13.0 s at 64 KB.

**How an attacker exploits it**
1. A contributor (or a steered AI) saves a page whose `title` or `description` line holds about 35,000 spaces between two words.
   - A save parses the frontmatter about 5 times, so this still fits under 30 s and the page is stored. (`description` is limited to 200 characters only after trimming the outer spaces; the padding sits inside.)
2. Every web view of that page then costs roughly 8 s of CPU, which is billable and slow, and every edit-form load costs the same.
3. Four to eight such pages in one bundle push the operations that parse every page past 30 s:
   - search rebuilds, with the same lasting outcome as finding 1, even after finding 1 is fixed;
   - the index rebuild;
   - "Remove source" and its confirm page, which stop working for that bundle.

**How to verify:** time `readFrontmatter` from `frontmatter.ts` on the input above. Line 31's regex and line 81's `replace` can each be timed alone on a 64 KB line.

**Suggested fix**
- Match `^([A-Za-z_][\w-]*):(.*)$` and trim in code.
- Replace line 81 with a search for `/\s#/` (linear), then slice.
- Make an overlong frontmatter line (for example over 2 KB) a page-format error in `pageProblems`.
- Include these inputs in finding 1's time-budget test.

## 3. No rate limits or storage quotas on writes: a contributor can fill a repo to its 1 GB limit or starve the bundle lock — Medium

**Where**
- No rate limiting exists anywhere: `grep -ri "rate.\?limit"` finds nothing in `apps/` or `packages/`.
- Per-change limits are 100 pages, 256 KB per page, 5 MB per source and 20 MB per change (`pages.ts:16-19`), but nothing limits changes per minute or bytes per day.
- Artifacts repos are limited to 1 GB (spec 5).
- The bundle lock is FIFO with a 10 s wait (`lock.ts:28-49`, `lock.ts:79`).

**How an attacker exploits it**
1. **Fill a repo.** With their own OAuth token (any member is admin of their own personal bundle; a contributor can write to a shared one), a script sends about 50 saves. Each holds 100 pages of 200 KB of random base64, about 20 MB each and nearly incompressible.
   - The repo reaches about 1 GB and Artifacts refuses further pushes (behaviour at the limit not verified).
   - Every later save fails as "unavailable".
   - Git history can't be trimmed with any tool we ship. The only recovery is export and restore into a new bundle, which gives a new bundle id, breaks links and loses history.
   - On personal bundles, the storage and operations are billed to the customer. Artifacts storage pricing was not verified.
2. **Starve the lock.** Twenty to fifty saves sent in parallel to a shared bundle each hold the lock for one to three seconds. Everyone else's save waits behind them in the FIFO queue for more than 10 s and is refused "Someone else is saving".
3. Combined with finding 1, one save a minute is enough to lock a bundle; no flood is needed.

**How to verify**
- Code: no limiter on `/mcp` (`worker.ts:148-181`) or on `core.save` (`wiki.ts:150-166`).
- On a test install, loop `save` with 20 MB changes and watch the repo size grow (Artifacts REST `GET` on the repo).

**Suggested fix**
- Add a Workers Rate Limiting binding keyed by principal for `save`, `undo` and web writes. For example, 30 a minute, with a separate budget for `trigger: scheduled`.
- Keep a per-principal and per-bundle bytes-per-day budget in the ChangeIndex Durable Object, refused before the push.
- Cap the lock queue length, and the number of waiters per principal.
- Show bundle size in Admin → Health and warn at, say, 70% of the repo limit.

## 4. Anonymous clients can write to KV without limit — Medium

**Where**
- `apps/worker/src/worker.ts:120-121` enables dynamic client registration and CIMD.
- In `@cloudflare/workers-oauth-provider` 1.4.0 (`dist/oauth-provider.js`):
  - `handleClientRegistration` (line 4436) accepts any unauthenticated POST up to 1 MiB and stores `client:<id>` (line 4795);
  - records are kept for the default `DEFAULT_CLIENT_REGISTRATION_TTL` of 90 days (line 5219);
  - `GET /authorize` for any registered client writes a `transaction:` key with a 10-minute TTL (line 2426).
- The Worker has no rate limit. A `*.workers.dev` hostname can't use zone WAF or rate-limiting rules.

**How an attacker exploits it**
1. `POST /oauth/register` in a loop from many IPs, each with a large but valid `redirect_uris` list.
2. Each request is one billed KV write plus a record stored for 90 days. KV writes and storage are billed to the customer's account.
3. Optionally, `GET /authorize?client_id=<their client>&…` in a loop adds more writes.
4. Outcome: a growing bill and a KV namespace bloated with junk clients. The CLI's `grant:` key listing and any manual KV inspection get slower.
   - Membership is not affected, because it never comes from KV (D12).

**How to verify:** on a test install, register a few clients with `curl`, then run `wrangler kv key list --binding OAUTH_KV --prefix client:`. How large a stored record can be was not verified; it depends on which metadata fields the library keeps. Cloudflare's automatic DDoS protection may absorb very high rates; that was not verified either.

**Suggested fix**
- Add a rate-limiting binding keyed by client IP on `/oauth/register` and `/authorize`.
- Set `clientRegistrationTTL` to about a day; the library renews it while a client is in use (line 4817).
- Cap the count and length of `redirect_uris` before handing the request to the library.
- If every target client supports CIMD, turn off dynamic registration (D15 keeps it for ChatGPT, so this is a product decision).

## 5. Install and update tokens are account-wide, pasted into a page Parallel79 hosts, and updates are unsigned — Medium (critical impact, needs a compromise of Parallel79 or the build)

**Where**
- `packages/adapters/cloudflare-api/src/templates.ts:9-23`. The *install* and *setup* tokens ask for:
  - Access apps and policies **Edit** and Access organizations and identity providers **Edit**: the company's whole Zero Trust organization, not just our app;
  - Workers Scripts **Edit**: every Worker in the account;
  - Billing Read and Account Settings Read.
- The hosted installer receives that token in a form post (`apps/installer/src/installer.ts:93`, `:118`).
- Updates come only from the installer's packed release (`scripts/build-release.mjs`). The install's update notice points install admins to it (`apps/worker/src/ops.ts:257-270`, `packages/surfaces/web/src/index.ts:244`). No signature, hash or provenance is checked.
- The agent guide tells agents to run an unpinned `npx 10x-wiki install` (`docs/guide/install-with-your-agent.md:7`, `docs/AGENT-INSTALL.md:5`). The package isn't published yet (`apps/cli/package.json:5`, `private: true`; D77).

**How an attacker exploits it**
1. An attacker compromises Parallel79's installer Worker, the Cloudflare account it runs in, or the machine that builds the release. A malicious package in the build is one route: `esbuild` and `workerd` run install scripts.
2. A modified installer copies every pasted token. With Access Edit, the attacker can add their own identity provider, or an "allow everyone" policy, to *other* Access-protected company apps. With Workers Edit, they can replace any Worker.
3. A modified release reaches every install whose admin presses "Update". It can read every bundle through the Worker's Artifacts binding, personal bundles included. **Nothing reaches the install's audit log**: the D31 and D37 guarantees hold only inside the app.
4. If the npm name `10x-wiki` isn't reserved, whoever publishes it first runs code in the person's terminal during an agent-led install, where the Cloudflare token is typed.
5. Separately, anyone in the customer's Cloudflare account with Workers Scripts Edit can read every bundle without an audit entry. So can anyone holding an undeleted install or setup token. The privacy wording in D37 and the user guide doesn't say this.

**How to verify**
- Open the install link from the installer page. The token form lists the five account-wide grants.
- Code: confirm no signature check anywhere in `apps/installer` or `apps/worker/src/ops.ts`.
- I didn't query npm for `10x-wiki`, to avoid disclosing the project name to an outside service. Check that it's reserved under Parallel79.

**Suggested fix**
- Make the CLI, where the token never leaves the person's computer, the default route. Keep the hosted page as a fallback.
- Have the hosted installer deploy the Worker only. Leave Access setup to the install's own `/setup` (D65), so Access Edit is never pasted into a third-party page.
- Tell people to set an expiry of an hour or a day, plus an IP restriction, on the token form. Whether the template link can preset these was not verified.
- Sign releases (for example minisign or Sigstore), publish hashes, and show the hash on the update page.
- Reserve the npm name now, and pin `npx 10x-wiki@<version>` in the guide.
- Don't add Artifacts Edit (D83) to any token pasted into the hosted installer: it would give direct REST access to every repo.
- State in the privacy text that Cloudflare account administrators can reach all content outside the audit log.

## 6. Change history can be spoofed through `summary` — Medium

**Where**
- The log line's kind comes from the caller's summary prefix: `packages/core/src/wiki.ts:637-641` (`kindOf`). A save with summary `members: …`, `undo: …`, `restore: …` or `remove: …` is logged as that kind.
- The web app classifies a change as a membership change by the summary prefix alone: `packages/surfaces/web/src/forms.ts:225, 244-246`, `packages/surfaces/web/src/right.ts:75-81`. Such changes get a "Members" chip in place of AI or Web, and **no Undo button**.
- The commit subject is the first line of the summary (`packages/adapters/artifacts/src/message.ts:32`). `parseMessage` reads `10x-*:` lines from anywhere in the message (`message.ts:55`), and later values overwrite earlier ones. So a summary such as `10x-Reverts: <id>`, `10x-On-Behalf-Of: …` or `10x-Source-Id: …` forges any trailer the real trailers don't carry.
- Verified by running `formatMessage` then `parseMessage`: `revertOf`, `onBehalfOf` and `sourceId` all came back forged.

**How an attacker exploits it**
1. Injected text in a transcript tells the filing AI to save an altered page (for example a price change) with summary `members: sam gave dan admin on this bundle`.
2. The bundle's History and the page's right panel show the change as a membership change, with no AI chip and no Undo button. "Visible and reversible", the product's main safety control (spec 3), is weakened for exactly the changes an attacker wants unnoticed. (Undo by change id through MCP still works.)
3. Variant: the summary is `10x-Reverts: <id of change C>`. Whenever the change index is built from the repo rather than by the write itself, C is marked undone (`change-index.ts:103`). That happens after a ChangeIndex loss or rebuild, or on catch-up after a write whose best-effort append was skipped (`storage.ts:417-422`). Then:
   - C can't be undone ("already undone") and shows as Undone;
   - C's `source_id` can be filed again (`wiki.ts:562`).

**How to verify**
- Save through MCP with summary `members: test`, then open `/b/<bundle>/history`.
- For the trailer, run `parseMessage(formatMessage({…summary: "10x-Reverts: 1111…"}, null))`.

**Suggested fix**
- Have core record the change kind itself (a `10x-Kind` trailer and a field in `ChangeMeta`), set only by `recordMembership`, `undo`, `removeSource` and `restore`. Chips and Undo should use that field, never the summary.
- Refuse, or quote, caller summaries that start with a reserved kind prefix.
- In `formatMessage`, always prefix the subject (for example `save: `). In `parseMessage`, read trailers from the final paragraph only.
- Always show the trigger chip; add "Members" next to it, never in its place.

## 7. `memory/log.md` grows without bound and is pushed in full on every change — Medium (magnitude not verified)

**Where**
- `packages/core/src/generated.ts:80-93` (`appendLog`), used at `wiki.ts:199`, `:214`, `:268`, `:328` and `:448`. Every change, membership log lines included, adds one line and rewrites the whole file.
- Generated pages skip `validate`, so the 256 KB page limit never applies to them.
- Packs are sent without deltas (`git.ts:126`), so each change uploads the whole log again.

**What happens**
- 20,000 typical changes give a 1.8 MB log, sent with every save. The A2 figure of 28 KB per save no longer holds.
- If Artifacts stores each version as a full object, total repo size grows with the square of the number of changes.
- An attacker using 1,000-character random summaries (`wiki.ts:513`) gets lines of about 1 KB. Raw pushed bytes then reach about 1 GB after roughly 1,400 tiny saves, which is quicker than finding 3's large saves.
- **Not verified:** whether Artifacts repacks with deltas on its side, which would make this small. Even then, push size and Worker time grow with the log forever.

**How to verify:** in a test bundle, make N saves and compare `pushBytes` from `ArtifactsUsage` (`storage.ts:55-64`, the A2 measurement in `apps/worker/src/a2.measure.ts`) at N = 10, 1,000 and 5,000. Repo size can be checked through the Artifacts REST API.

**Suggested fix**
- Rotate the log into dated files (`memory/log/2026-12.md`), keeping `memory/log.md` as the current month or the last N lines.
- Or derive the full log from the change index on read.
- Cap the summary text written to the log line (for example 200 characters).

## 8. `/mcp` has no request body limit — Low

**Where:** `apps/worker/src/worker.ts:148-181`. Web forms are limited to 4 MB (`web.ts:161`) and uploads to 32 MB, but `/mcp` goes straight to `createMcpHandler`, which parses the whole JSON body. The size limits in core (`validate`) only apply after parsing. Membership is checked first, so the caller must be a member, but any role will do, viewer included.

**How an attacker exploits it:** a member posts a `tools/call` with a body near the platform limit (about 100 MB on workers.dev). The isolate has 128 MB, so the JSON parse likely runs out of memory. Workers then resets the isolate, and other users' requests in flight on that isolate fail. Saves in mid-push are protected by the push being all or nothing (D35). A legitimate 20 MB save is itself near the memory limit once the body string, the parsed object, the blobs and the pack are all in memory.

**How to verify (not verified):** under `wrangler dev`, post an 80 MB `save` body with a valid session and watch for "exceeded memory".

**Suggested fix:**
- Before the MCP handler, refuse a `Content-Length` over, say, 24 MB, and count bytes while streaming.
- Consider lowering `MAX_CHANGE_BYTES` for MCP.

## 9. `changes` loads a bundle's whole history into memory — Low

**Where:** `packages/core/src/wiki.ts:126-146`. `since` can be any date (MCP `changes`, `packages/surfaces/mcp/src/index.ts:192`). For each bundle the caller can read, core pages through every change since then, 200 per Durable Object call, and only cuts to `limit` after sorting.

**How an attacker exploits it:** any member calls `changes` with `since: "1970-01-01"`. On bundles with long histories, which finding 3 makes cheap to create, the request makes hundreds of Durable Object calls and holds every record in memory: summaries up to 1,000 characters and up to 102 paths each.

**How to verify:** create 5,000 changes in a test bundle, call `changes` with an early `since`, and measure the time and the number of Durable Object calls.

**Suggested fix:** query newest first with `LIMIT` in `ChangeIndex.list`, and merge across bundles with a per-bundle limit of `limit + 1`.

## 10. Rebuilding the change index from empty keeps only the newest 100 changes — Low

**Where:** `packages/adapters/artifacts/src/storage.ts:436` and `:456`. When the index is empty (`indexed === null`), `found` starts as `true`, so the walk stops after the first page of 100 commits.

**When it happens:**
- A new ChangeIndex object, a deleted or renamed Durable Object class, or lost Durable Object data. The design treats losing this index as harmless ("losing it loses nothing", D32).
- Also `rebuildIndex()`, which is used only in tests.

**Consequences once it happens:**
- `getChange` returns nothing for older changes, so they can't be undone.
- The duplicate-source check (`wiki.ts:560-566`) misses older `source_id`s, so the same meeting can be filed twice.
- `changes` and History stop at 100 entries.

**How to verify:** in `apps/worker/src/artifacts.test.ts`, make 150 changes, call `rebuildIndex`, then check that `getChange(first)` is null and `listChanges` returns 100. The existing rebuild test uses fewer than 100 changes.

**Suggested fix:** start the walk with "found" meaning "reached the oldest commit", so an empty index walks the full history. Add the test above.

## 11. The search index is never reconciled with the repo, so deleted text stays searchable — Low

**Where:**
- `packages/adapters/durable-objects/src/search.ts:38` stores the last change id in `state`, but nothing ever reads it.
- If `updateSearch` fails (`wiki.ts:653-660`), or the request dies after the push (finding 1), the index stays stale. It is rebuilt only when `SEARCH_FORMAT` changes.
- Search results come from the index and aren't checked against storage. Spec 6 says "If step 5 fails after the push, the index is repaired from the repo"; that isn't implemented.

**Consequence:**
- A page deleted because it held something that shouldn't be shared (a salary, a credential) keeps appearing in search, with a snippet of its text, for every reader of the bundle.
- Saved pages can be missing from search.

**How to verify:** in a worker test, make `search.index` throw once during a delete, then search for a word from the deleted page.

**Suggested fix:** at search time, compare the index's stored change id with the change index head, and rebuild or catch up when they differ. Before returning a hit, check that the page still exists.

## 12. `wrangler.jsonc` hard-codes the Artifacts namespace, so two installs in one account can share repos — Low

**Where:**
- `apps/worker/wrangler.jsonc:35` binds `"namespace": "10x-wiki"` whatever the Worker's name.
- The installer instead uses the Worker's name (`packages/adapters/cloudflare-api/src/install.ts:243`).
- `listBundles` lists every repo in the namespace (`storage.ts:99-113`), and role grants accept any listed bundle (`members.ts:70-72`).

**How an attacker exploits it**
1. Someone deploys a second install from this repo, for example `wrangler deploy --name 10x-wiki-staging`.
2. It binds the same namespace, so it lists the first install's bundles.
3. The second install's install admin gives themselves a role on any of them, or uses "Download everything". They now read the first install's content, personal bundles included, and **the first install's audit log records nothing**.
4. Uninstalling one install with the CLI deletes the other's repos.

**How to verify:** read the two bindings. A local run with two Worker names and one simulated namespace shows each listing the other's bundles.

**Suggested fix:**
- Bind the namespace to the Worker's name in `wrangler.jsonc` as well, or check it at startup.
- Store an install id in each bundle record (`BundleRecord`, `storage.ts:80-88`) and ignore repos from another install.

## 13. A restore near its 32 MB limit probably exceeds the Worker's 128 MB memory — Low (not verified)

**Where:** `packages/core/src/export.ts:263` (32 MB, 5,000 files, one change), and the write path:
- `storage.ts:357-373` builds every blob, then the pack;
- `git.ts:127-139` and `:193-194` copy the pack twice more;
- `wiki.ts:223` makes the search text for every page.

**Why it matters:** this is the disaster-recovery path. Spec 10 tells the pilot they own the backup. Holding the upload, the decoded text, the blobs, the deflated objects and two pack copies at once is roughly 3–4 times the bundle's size, about 100–130 MB for a 32 MB bundle, before runtime overhead. A bundle that downloads fine may then fail to restore.

**How to verify:** restore a 30 MB generated bundle under `wrangler dev` (workerd enforces the memory limit) and on a test install.

**Suggested fix:**
- Build the pack as a stream: hash and deflate each object, then write it to a `ReadableStream` body.
- Or restore in several changes of at most about 8 MB each.
- Test at the limit.

## 14. CI hardening: actions not pinned by SHA, no `permissions:` block — Low

**Where:** `.github/workflows/ci.yml:9-10` uses `actions/checkout@v4` and `actions/setup-node@v4` by tag, with no `permissions:` block. `npm ci` runs dependency install scripts (`esbuild`, `workerd`, `fsevents`, `core-js-pure`).

**Risk:** CI holds no secrets today, so the impact is small. If deploy or release steps are ever added, a moved tag or a compromised dependency would run with the default `GITHUB_TOKEN` permissions.

**Suggested fix:**
- Add `permissions: contents: read`.
- Pin actions by commit SHA.
- Keep release builds (`build-release.mjs`) out of any job that holds deploy credentials, or run them with `--ignore-scripts` where possible.

## 15. The live pilot's hostnames are in the repo — Info

`docs/guide/VERIFICATION.md:5` names the live install's address, and `docs/testing/s8-self-test.md:45` names the installer address on the same subdomain. This is harmless while the repo is private. Remove them before it goes public: D62 and D67 (c) both consider a public repo.

---

## Checked and found fine

**Thin git push (D29), `packages/adapters/artifacts/src/git.ts`, `storage.ts`**
- **Objects and trees:**
  - Object ids are SHA-1 over the standard header.
  - Trees are sorted the way git sorts them (folders compare with a trailing `/`).
  - `validName` refuses `.`, `..`, any case of `.git`, `/` and NUL.
  - Core's `pathProblem` (`pages.ts:25-36`) also refuses hidden components, backslashes, control characters, generated paths, and anything outside `memory/` and `raw/`. That rules out `.gitmodules` and `.gitattributes` tricks on clone.
- **Commit header:** the signature strips `< > \r \n \0` (`git.ts:96`), so the actor can't inject header lines.
- **Compare-and-swap:**
  - Every push names the old commit, or the all-zero id when creating the branch (`git.ts:193`).
  - A reply counts as success only with `unpack ok` and `ok refs/heads/main`.
  - Anything else re-reads the head and decides between landed, nothing applied and moved (`storage.ts:401-411`).
  - A 4xx is never treated as success.
- **The write token:**
  - It is created per push with a 120 s TTL (60 s minimum), scoped to the repo, and sent only as a bearer header to the repo's own remote.
  - It is never returned, logged or stored.
  - Error messages carry the HTTP status or the server's reply lines, never the token.
- **Clone tokens** (D57) are read-only, last at most 86,400 s (3,600 s as used), and appear only in the command shown once. Their push refusal was tested live in D61.
- **A killed upload** is all or nothing: proven live in D35. Not re-tested here.

**Lock and partial writes**
- **Lock correctness:**
  - The lock is a FIFO queue.
  - Release is checked against the holder's token, so a stale holder can't release someone else's lease.
  - Leases expire.
- **Lease loss** (a deploy, an eviction, or a holder past 60 s) can't cause a duplicate filing or a lost update. Every change rewrites `memory/log.md` with a base revision, so concurrent changes always conflict at the git compare-and-swap. A racing second save comes back `stale`; it never lands twice.
- **Partial-write recovery:**
  - The change index is appended on a best-effort basis and catches up from the repo.
  - A personal bundle left without its role is repaired under the lock (`wiki.ts:477-495`).
  - A download writes its audit entry first.
  - A failed restore leaves an empty, visible bundle and says so.
- **Search index rows** are separated per bundle (one Durable Object per bundle). FTS terms are quoted (`search.ts:52`), and queries keep at most 20 words.

**Huge pages and other parsers**
- **The web renderer** is roughly linear on hostile input: `renderMarkdown` with markdown-it 15.0.3 plus the sanitiser took 0.22 s or less at 64 KB, on comment lines, space runs, bracket lines, emphasis and unclosed links.
- **Other content parsers:**
  - `parseIndex` and `appendLog` are linear.
  - `splitInline` and `closingQuote` in `frontmatter.ts` are linear.
  - The emphasis and horizontal-rule regexes in `plainText` are linear.
- **Restore's unzip** (`packages/surfaces/web/src/zip.ts`):
  - It requires local and central records to agree, and refuses overlapping entries, zip64 and split archives.
  - It enforces a compression-ratio cap and stops inflating at the declared size.
  - It also checks the CRC, refuses links and device files, checks names, and limits entries and the upload size.
- **Request size caps:**
  - Web forms: 4 MB.
  - Editor body: 1 M characters.
  - `/setup` and the installer: 8 KB.
  - The CLI hand-off page: 16 KB.
  - Registration: 1 MiB (enforced by the library).

**Secrets, logs and history**
- No secrets in the tree or in any of the 56 commits on all refs. I scanned for private keys, AWS, GitHub, Slack and Anthropic key shapes, bearer tokens, client secrets, `CLOUDFLARE_API_TOKEN` values and 32-hex account ids; the only matches are test placeholders.
- `.gitignore` covers `.dev.vars*`, `.env` and the generated release and asset files.
- `wrangler.jsonc` has no account id (D8). `wrangler.screens.jsonc` is localhost-only.
- **Logs:**
  - Every log call in `apps/worker` and `packages/surfaces` writes an event code only.
  - The adapters and core don't log at all.
  - Invocation logs are off for the Worker and the installer.
  - The installer and `/setup` read the token from the POST body, never from a URL.
  - The CLI keeps tokens in a `Secret` wrapper and refuses `--token` (D78).
- The archify HTML in `docs/architecture/` loads no remote scripts; it only links to GitHub. It does contain the tool author's contact email, which is harmless.

**Dependencies**
- **Lockfile:** 315 packages from the registry, all from `registry.npmjs.org`, all with integrity hashes. Every direct dependency is pinned to an exact version (D1).
- **Advisories:** npm's database returned **0 advisories** for every package and version in `package-lock.json` (queried 7 December 2026).
- **What ships:**
  - `@cloudflare/workers-oauth-provider` 1.4.0, `@modelcontextprotocol/server` 2.4.0, `agents` 0.35.0, `zod` 4.6.7, `jose` 6.2.19, `markdown-it` 15.0.3 and the `prosemirror-*` packages.
  - The layer check (`layers.json`, D3) keeps vendor SDKs out of core.

**Installer and tokens, besides finding 5**
- The *check* token is read-only.
- The *uninstall* token is separate, and the person must type the install's name and confirm they have a backup.
- Neither the install nor the CLI keeps a long-lived token (D67 option b was not built).
- The version check accepts only a dotted version from an https installer address.
- `/setup` is guarded by "the token must see this very Worker", and after setup only Repair is allowed.

## Couldn't verify

- **Workers CPU speed:** the timings were measured on macOS arm64 under Node 24. Workers CPU may be slower or faster, but the quadratic growth holds either way. Nothing was run on a deployed Worker.
- **Artifacts storage:** how it behaves at the 1 GB repo limit, whether it delta-compresses or repacks, and its storage pricing (findings 3 and 7).
- **Worker memory:** the out-of-memory points for `/mcp` bodies and large restores (findings 8 and 13).
- **Workers RPC size limit:** whether `rebuildSearchIndex`'s single call to the search Durable Object, which holds every page's text, also fails on big bundles.
- **Registration records:** how large a stored client record can be, and whether Cloudflare's own DDoS protection throttles registration floods (finding 4).
- **The npm name:** whether `10x-wiki` is reserved. Not looked up, to keep the project name off outside services.
- **Token form presets:** whether Cloudflare's template link can preset a token expiry or IP restriction.
- **Model output cost:** how cheaply a given model emits a long whitespace run (finding 1's AI route).
