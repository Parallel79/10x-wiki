# Security fix plan

*Draft for review, 7 December 2026. It merges the four reviews in this folder. All four cover `main` at `bf8fe78`, and line numbers refer to that commit.*

| Review | File | Findings |
|---|---|---|
| Identity and access | `REVIEW-IDENTITY.md` (ID) | 1 high, 2 medium, 6 low |
| Authorisation and data paths | `REVIEW-AUTHORISATION.md` (AZ) | 5 medium, 2 low |
| AI and content attacks | `REVIEW-AI-CONTENT.md` (AI) | 2 high, 1 medium, 3 low |
| Storage, infrastructure and supply chain | `REVIEW-STORAGE.md` (ST) | 1 high, 6 medium, 7 low, 1 info |

37 findings reduce to **27 fixes**, because several reviews found the same problem. A fix takes the highest severity any review gave it. Findings are referred to as review code plus number, for example ID1 or ST6.

**Status, 7 December 2026:** phase 1 is built on branch `shahed-p79/security-fixes-phase1`, not yet committed or deployed. F1, F2, F13, F14, F15, F19, F20, F23 and F27 are done; F22 is partly done. The build passes and so do all 897 tests. Phase 1 also raised two new questions (D-H and D-I below). The decisions are recorded as D85 and D86 in `docs/DECISIONS.md`. Phases 2 to 5 are not started.

**Items marked "Decision" need your answer before work starts.** Everything else can go ahead once you approve the plan. As each decision is approved, it goes into `docs/DECISIONS.md` as usual.

---

## 1. All fixes at a glance

| Fix | What | Severity | Found in | Effort | Decision? | Phase | Status |
|---|---|---|---|---|---|---|---|
| F1 | Linear-time page parsing (CPU denial of service) | High | ST1, ST2 | S | No | 1 | Done |
| F2 | Change kind recorded by core; trailers can't be forged | High | AI-H2, AZ1, ST6 | M | No | 1 | Done |
| F3 | Per-connection scope for AI apps | High | AI-H1, AZ4, AZ5 | L | **Yes** | 3 | Not started |
| F4 | Consent phishing: connected-apps page, allowed redirect hosts, honest consent text | High | ID1 | M | **Yes** | 3 | Not started |
| F5 | Personal bundle not handed to a returning or recycled email | Medium | ID2, AZ3, AI-L3 (owner part) | S | **Yes** | 2 | Not started |
| F6 | Only a bundle admin, on the web, can undo a source removal | Medium | AZ2 | S | No | 2 | Not started |
| F7 | No text hidden from people but visible to AI | Medium | AI-M1, AZ7 | M | No | 2 | Not started |
| F8 | Rate limits and write quotas | Medium | ST3, ST4, ID9 | M | **Yes** (numbers) | 4 | Not started |
| F9 | `memory/log.md` stops growing without bound | Medium | ST7 | M | **Yes** | 4 | Not started |
| F10 | Shared computer: next person isn't signed in as the last | Medium | ID3 | S, plus a live test | **Yes** | 5 | Not started |
| F11 | Install, update and supply-chain hardening | Medium | ST5 | L | **Yes** | 5 | Not started |
| F12 | Session key held in the member registry | Low | ID4, ID5, ID8 | M | No | 3 | Not started |
| F13 | Refresh callback fails closed | Low | ID6 | S | No | 1 | Done |
| F14 | Clone tokens: shorter, and checked for cross-repo reads | Low | ID7, AZ "couldn't verify" | S | No | 1 | Done; live check to do |
| F15 | Install scope can't be used as a bundle id | Low | AZ6 | S | No | 1 | Done |
| F16 | `mailto:` leave step shows every recipient | Low | AI-L1 | S | No | 2 | Not started |
| F17 | Remote images refused in pages | Low | AI-L2 | S | No | 2 | Not started |
| F18 | Restore starts a new log | Low | AI-L3 | S | No | 2 | Not started |
| F19 | `/mcp` request body limit | Low | ST8 | S | No | 1 | Done (already enforced by the MCP SDK) |
| F20 | Change index rebuild walks the full history | Low | ST10 | S | No | 1 | Done (moved into phase 1) |
| F21 | Search index catches up; deleted text leaves search | Low | ST11 | M | No | 4 | Not started |
| F22 | Artifacts namespace follows the Worker's name | Low | ST12 | S | No | 1 | Partly done; needs D-I |
| F23 | CI hardening | Low | ST14 | S | No | 1 | Done |
| F24 | Pilot hostnames out of the repo | Info | ST15 | S | No | 5 | Not started |
| F25 | `changes` reads only what it returns | Low | ST9 | S | No | **Deferred** | Deferred |
| F26 | Restore at 32 MB fits in memory | Low (not verified) | ST13 | M | No | **Deferred** | Deferred |
| F27 | `preview_urls: false` set explicitly | Low (not verified) | ID "not verified" | S | No | 1 | Done |

Effort: **S** is under half a day, **M** is one to two days, **L** is three days or more.

**Lows included and left out.** All lows are recommended except two:
- **F25 deferred:** it's performance, not confidentiality, and F8's rate limits cap the abuse.
- **F26 deferred:** it isn't verified, so measure it first. It moves to phase 4 if the test fails.

The lows are worth taking because they're small, or because a medium fix already touches the same code. F12 is the one exception: it's medium-sized, but one change closes three lows.

---

## 2. Decisions for you

Each decision has a recommendation. Phases 1 and 2 can start on everything except F5 while you consider these.

### D-A. How much may a connected AI app do? (F3)

**The problem.** Today an AI app has your full role in every bundle. A planted instruction can make it copy a restricted bundle into a wider one (AI-H1, AZ4). Spec 11.2's "an agent gets the overlap" exists in `authorise` but is never used.

| Option | Effect |
|---|---|
| **a. Scope chosen at consent (recommended)** | Pick bundles and read/write on the consent page. The choice lives in the grant, and core applies the overlap rule. Default: read all your bundles, write only your personal bundle. |
| b. Read-only by default, writes as an opt-in per app | Safer still, but every save needs an extra step the first time. |
| c. Keep today's behaviour | Record it as an accepted risk in DECISIONS. The guides remain the only defence. |

**My recommendation: (a).** S9's scheduled connections need exactly this mechanism, so it does double duty. It also shrinks what a phished grant can do (F4).

**Your call is the default.** "Write personal only" will surprise someone who filed straight into a team bundle before. Changing the scope means reconnecting the app.

**Spec change:** sections 5 and 11.2 say how a connection's scope is set. The Identity props gain a `scope` field.

### D-B. Which AI apps may connect? (F4)

**The problem.** Anyone can register an app named "Claude" and send a member a consent link (ID1). Within Access's 24-hour session there's no code step after Continue. Nobody can see or end that connection.

**Recommendation:**
1. **Connected apps page,** under the account menu. It lists each grant (app name, where access goes, date, scope from D-A) with a **Disconnect** button. Install admins get the same view per person on Admin → People. Build this regardless of the rest. There's no decision in it.
2. **Allowed app addresses per install.** An install setting, defaulting to Claude's and ChatGPT's redirect hosts. Any other host is refused at `/authorize` until an install admin adds it, with an audit entry.
3. **Consent text.** The heading names where access is sent, not the app's self-chosen name. Remove "Next you will confirm your email with a one-time code", which isn't true within the 24-hour session.

**Your call:**
- whether (2) refuses unknown hosts or only warns. Refusing is safer, but breaks Claude Code, Cursor and the like until an admin adds them;
- whether to keep dynamic registration at all. ChatGPT needs it (D15), so I'd keep it behind the allow-list.

### D-C. What happens to a leaver's personal bundle? (F5)

**The problem.** If the same email is invited again, `ensurePersonal` silently makes its new holder Admin of the old notes, with no audit entry (ID2, AZ3).

**Recommendation:**
- On removal from the install, re-own the bundle as `former:<email>:<date>`. It shows on Admin → Bundles as "Personal notes of <email> (left <date>)".
- A returning person gets a new, empty personal bundle. An install admin can still grant them the old one, through `setBundleRole`, so it's audited.
- Restore refuses `personal: true` unless the owner is a current member.

**Your call:** confirm that a rehire starting with an empty personal bundle is what you want. The alternative is a "Give back" button for install admins, which is audited.

### D-D. Rate-limit numbers (F8)

**Proposed starting values,** stored as constants that are easy to change:

| What | Limit |
|---|---|
| Saves, undos and web writes | 30 a minute per person |
| Bytes written | 200 MB a day per person |
| Bytes written | 500 MB a day per bundle |
| `/oauth/register` | 10 an hour per IP |
| `/authorize` and `/sign-in/start` | 60 an hour per IP |
| Client registrations | kept 1 day, not 90 |

**Your call:** confirm these, or tell me what a heavy pilot user does in a day. Is a 50-page meeting sync realistic?

### D-E. The log file (F9)

**Recommendation:** keep `memory/log.md` as the last 200 lines, and move older lines into `memory/log/2026-12.md`, one file per month. Each change still rewrites a small file. History in the web app reads the change index, so it's unaffected.

**Your call:** whether AIs following the guides need the full log in one file. The guides say to read `log.md` for recent activity, which 200 lines covers.

### D-F. Shared computers (F10)

Three options were listed in D45. **Recommendation:** first test the cheapest:
1. set the Access app's `session_duration` to its minimum;
2. check on the test account whether Access asks for the code again after sign-out.

If it works, `/setup` and Repair set it, and Health checks it. If not, the fallback is a self-hosted Access app on a custom domain, which is a bigger change.

Until then the signed-out page tells people on shared computers to close every browser window.

**Your call:** approve the live test. It needs a sign-in on the separate test account.

### D-H. The 4 MiB limit on `/mcp` (new, from F19)

**What phase 1 found.** The MCP SDK (2.4.0) already refuses any `/mcp` request body over 4 MiB, so F19 needed no code: a test now pins the SDK's limit. The catch is that a save through MCP can't be bigger than 4 MiB. Spec and the guide promise 20 MB per change and 5 MB per raw source.

| Option | Effect |
|---|---|
| **a. Lower the documented limits for AI apps (recommended)** | The guide and `get_guide` say about 4 MB per save, including the source. The web app's limits stay as they are. The safest option, and it matches what already happens. |
| b. Raise the SDK's `maxRequestBodySize` to about 24 MB | The promised limits become true for current clients. Clients on the older protocol stay at 4 MiB, and a bigger body costs more memory per request. |

**Your call:** (a) or (b).

### D-I. An install id in each bundle record (new, from F22)

**What phase 1 found.** The installer and CLI already name the Artifacts namespace after the Worker. Only a manual `wrangler deploy --name …` can share one with another install, and `wrangler.jsonc` now warns about that. A test checks that both config files match their Worker's name. A Worker can't read its own script name, so the plan's startup check isn't possible.

**Still open:** storing an install id in each bundle record, so an install ignores repos it didn't make. Bundles that installs already hold have no id, so we need a rule for them. **Recommendation:** an install claims every bundle without an id the first time it lists them after the update, and writes an audit entry for each. That's safe for every install made by the installer or CLI, since each has its own namespace.

**Your call:** the rule above, or leave F22 at the warning and the test.

### D-G. Install, update and supply chain (F11)

These are outward-facing, so each one needs your yes:

1. **Reserve `10x-wiki` on npm** under Parallel79 now. Pin `npx 10x-wiki@<version>` in the guides.
2. **Make the CLI the default install route.** The token never leaves the person's computer. The hosted installer page becomes a fallback.
3. **The hosted installer deploys the Worker only.** Access setup moves to the install's own `/setup`. Then no Access Edit token is ever pasted into a page Parallel79 hosts.
4. **Sign releases** (minisign or Sigstore). The update page shows the hash, and the install checks the signature before telling admins an update is ready.
5. **Privacy text** (D37 and the user guide) gets one more sentence: "Administrators of the Cloudflare account can reach all content directly, outside the audit log." It's true, and today nothing says it.

**My recommendation:** (1) and (5) now, since they're cheap and honest. (2) and (3) together with the next installer change. (4) before the second customer.

---

## 3. Phases

The order follows risk and dependencies. Each phase ends with its tests passing and a live check on the test install. Following your preference, each phase is offered as a commit plus a deploy for your review, and nothing is deployed without asking.

### Phase 1: quick fixes with no decisions — built, awaiting review

Built on `shahed-p79/security-fixes-phase1` and not committed yet. Each fix below keeps its original plan, then a **Done** note saying what was built and where it differs from the plan. Details are in D85 and D86.

**F1. Linear-time parsing** (High; ST1, ST2)
- **Problem:** one valid 256 KB page costs about 200 s of CPU in `plainText`. The save dies after its commit lands, holds the bundle lock for 60 s, and can break search for that bundle for good. Padded frontmatter costs seconds on every view.
- **Fix:**
  - In `packages/core/src/pages.ts:107-128`: process line by line, anchor the table-delimiter check on `line.trim()`, use `[^\]\n]+`, and find comments with `indexOf`.
  - In `packages/core/src/frontmatter.ts:31` use `^([A-Za-z_][\w-]*):(.*)$` and trim in code. At line 81, search for `/\s#/` and slice.
  - `pageProblems` refuses any frontmatter line over 2 KB.
  - Defence in depth:
    - cap `searchText` input at 64 KB;
    - run `updateSearch` after the lock is released (`wiki.ts:228`);
    - shorten the lease in `lock.ts:75` to just above the longest real save.
- **Test:** a time-budget test over a 256 KB hostile corpus (every pattern from ST1 and ST2), each parser under 200 ms. Add it to CI, so a new quadratic regex fails the build.
- **Done.**
  - Measuring first found more than the review did. 9 patterns took 1.5 to 14 s each on a 64 KB page: images, links, reference links, reference definitions, table rules, pipes, line ends, and two in the frontmatter reader. Reading the code found 3 more of the same kind: the block and inline maps in the frontmatter reader, and the line-break folding in `setFrontmatterValue` (`edit.ts`).
  - All are now linear: comments and links are found by hand-written scans, table rules are checked line by line, and frontmatter keys are split in code. Fuzzing old against new gave identical output on 200,000 random inputs for `plainText` and 300,000 for the frontmatter reader. The one intended difference: a reference definition no longer swallows the next line.
  - Frontmatter lines over 2 KB are refused, and `searchText` reads the first 64 KB of a page. `SEARCH_FORMAT` is 3, so every search index rebuilds once.
  - `pages.test.ts` times each parser on 31 hostile full-size pages against the 200 ms budget; each takes a few ms. CI runs it.
  - **Not done, on purpose:**
    - Search is still updated inside the lock. The search index has no ordering check, so updating it after the lock could leave a page's old text searchable.
    - The lease stays at 60 s. Shortening it needs a measured longest real save.

**F2. Change kind recorded by core** (High; AI-H2, AZ1, ST6)
- **Problem:** the caller's `summary` decides how a change is shown and parsed.
  - A summary `members: …` hides the Undo button and fakes a membership change.
  - A summary `10x-Reverts: <id>` marks another change "Undone", while its content stays live.
- **Fix:**
  - Add a `kind` field to `ChangeMeta` and a `10x-Kind` trailer. Only core sets it, in `recordMembership`, `undo`, `removeSource` and `restore`; saves get `save` or `sync`.
  - Chips, Undo buttons and log lines read `kind`, never the summary (`forms.ts:225, 244-246`, `right.ts:75-81`, `wiki.ts:637-641`). The trigger chip always shows; "Members" sits beside it.
  - `parseMessage` (`message.ts:54-55`) reads trailers from the last paragraph only. `formatMessage` (`message.ts:32`) prefixes a subject that looks like `10x-…:`.
  - `validate` refuses summaries starting with `members:`, `remove:`, `restore:` or `undo:`, in plain words.
  - Bump a change-index format version, so every bundle rebuilds once and drops forged values (as D43 did).
- **Spec 2.2 change:** `ChangeMeta` gains `kind`.
- **Test:** the round-trip probes from AI-H2. A `members:` summary is refused. History for a save always shows Undo.
- **Order:** F20 must land first or together, because this rebuild would otherwise keep only 100 changes.
- **Done** (D85).
  - `ChangeMeta.kind` and the `10x-Kind` trailer are set by core only. A save whose summary starts with `sync:` or has a source id is `sync`; otherwise it's `save`.
  - The field is optional in the interface, because older changes have none. Core's `changeKind()` reads those, trusting the summary only where the change's shape proves the kind.
  - Trailers are read from the last paragraph only, and a subject that looks like a trailer becomes `Summary: 10x-…`.
  - The reserved-summary refusal is in `save()`, not `validate`, because a restore uses `validate` with its own `restore:` summary.
  - The history and right panel always show the trigger chip, with "Members" beside it, and hide Undo by kind.
  - The change-index format is 2. Each bundle's index forgets itself once and rebuilds from the repo.
  - Spec section 6 now lists the kind. The conformance suite requires storage to round-trip it.

**F13. Refresh callback fails closed** (Low; ID6). In `worker.ts:128-129`, skip only `authorization_code`, and run `core.resume` for every other grant type. Add a test that lists the allowed grant types.
- **Done.** The check is now `checkGrant()` in `worker.ts`. A test runs it for refresh, token exchange, JWT bearer and an invented grant type: a removed member is refused and a member passes. The server advertises only `authorization_code` and `refresh_token`. Token exchange stays off (the library default), and the callback never allows a cross-client exchange.

**F14. Clone tokens** (Low; ID7, plus an open question in AZ)
- Lower `CLONE_SECONDS` (`export.ts:51`) to 600. Admin → People says links already issued stay valid until they expire.
- Live check: use a token made for bundle A against bundle B's remote with `git ls-remote`. It must be refused. If it isn't, this becomes High and moves to the top.
- **Done, except the live check.** `CLONE_SECONDS` is 600. The clone page says "10 minutes", and removing someone says a link they already got works until it expires. The guide's limits page, glossary and inventory are updated, and `llms-full.txt` is rebuilt. **The live check is still to do,** on the test account, with your OK.

**F15. Install scope isn't a bundle** (Low; AZ6). `bundleRole` in `authorise.ts:27` returns null for `INSTALL`, and for any id that isn't a well-formed bundle id for the configured backend. Test: an install admin reading or searching `bundle: "install"` gets `no_access`.
- **Done.** `isBundleId()` in `authorise.ts` checks the form and the backend. The test also covers saving, and ids with an empty part or another install's backend. Before the fix, `install` got past authorisation and storage answered `not_found`.

**F19. `/mcp` body limit** (Low; ST8). In `worker.ts:148`, refuse `Content-Length` over 24 MB before the MCP handler, and count bytes while reading.
- **Done, with no code change.** The MCP SDK already refuses bodies over 4 MiB, both by `Content-Length` and by counting while reading. A wrapper at 24 MB would never be reached, so it was removed. `worker.test.ts` pins the SDK's limit both ways, so an upgrade that drops it fails CI. This raised decision **D-H**.

**F22. Namespace follows the Worker** (Low; ST12)
- In `wrangler.jsonc:35`, take the namespace from the Worker's name, or check it at startup and refuse to run if it differs.
- Store an install id in each bundle record, and ignore repos from another install. This stops a second install in the same account from listing or exporting the first one's bundles.
- **Partly done.**
  - The installer and CLI already set the namespace to the Worker's name.
  - A Worker can't read its own script name, so a startup check isn't possible.
  - `wrangler.jsonc` now says the namespace must match `name`, and `scripts/test/dev-screens.test.ts` checks it for both config files.
  - The install id is not done; see **D-I**.

**F23. CI** (Low; ST14). Add `permissions: contents: read` and pin actions by commit SHA.
- **Done.** `checkout` and `setup-node` are pinned to their v4.4.0 commits, and checkout keeps no credentials (`persist-credentials: false`).

**F27. Preview URLs** (unverified; ID). Set `"preview_urls": false` in `wrangler.jsonc`.
- **Done.** The installer already set `previews_enabled: false`; now `wrangler.jsonc` does too, and a test checks it.

**F20** (planned for phase 4) was done here, together with F2: see phase 4.

### Phase 2: content and authorisation fixes (about 3 days, after D-C)

**F5. Personal bundles** (Medium; ID2, AZ3). Implement D-C.
- `removeFromInstall` re-owns the bundle (`members.ts:258-268`).
- `ensurePersonal` (`wiki.ts:477-495`) never grants a role on an existing bundle. It only repairs a bundle created in the last few minutes, and that repair goes through `audited()`.
- `restoreBundle` refuses a personal owner who isn't a member, and names the owner in the audit entry (`export.ts:307-323, 421`).
- **Test:** the remove, re-invite and list sequence from AZ3. The new holder gets a new empty bundle, and nothing is granted without an audit entry.

**F6. Undo of a source removal** (Medium; AZ2). In `core.undo` (`wiki.ts:239-247`):
- if the target change's `kind` (F2) is `remove`, require `administer`;
- refuse when `trigger` is `ai`, with "Ask a bundle admin to undo this in the web app";
- test: a contributor's undo is refused, and a bundle admin's on the web works.

**F7. Nothing hidden from people** (Medium; AI-M1, AZ7)
- **Refused by `pageProblems`, with a plain reason so the AI rewrites:**
  - tag characters (U+E0000–E007F);
  - bidi controls (U+202A–202E, U+2066–2069);
  - zero-width characters (U+200B–200D, U+2060, and U+FEFF except a leading BOM);
  - YAML block scalars (`>`, `|`) on `title`, `description` and `type`.
  - Refusing is better than stripping, because nothing ends up silently changed.
- **Applied to summaries too.**
- **Paths** (AZ7): `pathProblem` requires NFC, refuses `\p{Cf}`, and runs on `read` and `citedBy` too, in a read form that allows `memory/index.md` and `memory/log.md`.
- **Web view:**
  - Remove only the exact generated note comment (`markdown.ts:110`). Any other comment shows as a visible "Hidden note in this page" block.
  - "All properties" lists frontmatter lines the reader didn't parse.
  - Link reference definitions with a title show as "Link notes".
- **Test:** the AI-M1 probes all show or refuse. A page with existing hidden comments still opens, with the note visible.

**F16. `mailto:` links** (Low; AI-L1). In `views.ts:440`, list `to`, `cc` and `bcc` and the start of the subject and body. Simpler alternative: render `mailto:` links with any query as text. I'd choose the simpler one.

**F17. Remote images** (Low; AI-L2). `pageProblems` refuses images whose target isn't a relative path in the bundle. The web never shows them anyway.

**F18. Restore log** (Low; AI-L3). Start a new `memory/log.md` with one "restored from a download of <date>" line, and keep the old log as `raw/restored-log-<date>.md` (`export.ts:390, 461-462`).

### Phase 3: connections and sessions (about 6–8 days, after D-A and D-B)

These three share the consent page, the grant props and the registry. One design and one build.

**F12. Session key in the member registry** (Low; ID4, ID5, ID8). Do this first; F3 and F4 build on it.
- **The change:**
  - Each member gets a random `session_key` in the registry Durable Object.
  - `/callback` puts it in the grant props, and `core.resume` refuses props whose key doesn't match.
  - Removal and "sign out everywhere" replace the key.
  - The grant's user id becomes the registry's member id instead of `sha256(email)`.
- **What it fixes:**
  - **ID4:** a grant missed by KV listing no longer revives on re-invite.
  - **ID5:** a token record forged with KV write access fails, because it can't contain the key.
  - **ID8:** KV key names no longer reveal who is connected.
- **Migration:** existing grants have no key, so everyone signs in once. Say so in the release notes.
- **Spec 5 change:** "every request checks membership" becomes "membership and the member's current session key".

**F3. Per-connection scope** (High; AI-H1, AZ4, AZ5). Implement D-A.
- **Consent page:**
  - It lists the person's bundles with read and write ticks, defaulted as decided.
  - The choice goes into the grant props.
  - The MCP surface passes a connection principal as `onBehalfOf`, so `authorise.ts:27-33` applies the overlap.
- **Tool results:**
  - `read` and `search` wrap page text in `<page bundle=… path=… trust="untrusted">`.
  - `save`'s result names the bundle, its audience and member count.
- **Groundwork for S9:** the scheduled address will reuse this with its own resource, and the trigger will be set from the address (AZ5's five tests).
- **Test:** a connection scoped to bundle A can't read B. A read-only connection can't save. The AI-H1 cross-bundle copy is refused when B isn't in scope.

**F4. Consent phishing** (High; ID1). Implement D-B:
- the connected-apps page, with a Disconnect button for each grant and an admin view per person;
- the allowed-hosts setting, enforced in `showConsent` (`worker.ts:322`);
- new consent text (`pages.ts:55-75`);
- **test:** an unknown redirect host is refused or warned, as decided, and Disconnect ends that grant only.

### Phase 4: abuse limits and index health (about 4 days, after D-D and D-E)

**F8. Rate limits and quotas** (Medium; ST3, ST4, ID9). A Workers rate-limiting binding:
- keyed by principal on `save`, `undo` and web writes;
- keyed by IP on `/oauth/register`, `/authorize` and `/sign-in/start`.

Also:
- a bytes-per-day budget in the ChangeIndex object, checked before the push;
- a lock-queue cap, with a limit on waiters per person;
- `clientRegistrationTTL` of one day, and caps on the count and length of `redirect_uris`;
- bundle size on Admin → Health, with a warning at 70% of the 1 GB repo limit.

**F9. Log rotation** (Medium; ST7). Implement D-E, and cap each log line's summary at 200 characters.

**F20. Change index rebuild** (Low; ST10). `storage.ts:436, 456`: an empty index walks the full history. Test: 150 changes, rebuild, the first change still found. **This must land before or with F2** (see F2's order note).
- **Done in phase 1,** with F2. 150 real pushes took over a minute in the test runtime, so the log page size became an adapter option (`logPage`). The test uses pages of 4 commits and 15 changes, which crosses the same page boundaries. It fails on the old code and keeps only the newest 4.

**F21. Search catches up** (Low; ST11). At search time, compare the index's stored change id with the head, and catch up when they differ. Before returning a hit, check that the page still exists. That way a deleted salary page stops showing in search.

### Phase 5: install, supply chain and the shared computer (after D-F and D-G)

**F10.** The live test from D-F, then the setting in `createSignIn` (`install.ts:100-135`), and a Health check for it.

**F11.** The D-G items you approve, each as its own small change.

**F24.** Move the pilot's hostnames out of `docs/guide/VERIFICATION.md` and `docs/testing/s8-self-test.md` before the repo goes public.

---

## 4. Order and effort

```
Phase 1 (no decisions) ── built; F20 landed with F2
Phase 2 ── needs D-C for F5
Phase 3 ── needs D-A, D-B; F12 first, then F3 and F4
Phase 4 ── needs D-D, D-E
Phase 5 ── needs D-F, D-G
```

| Phase | Fixes | Effort | Blocked on |
|---|---|---|---|
| 1 | F1, F2, F13, F14, F15, F19, F20, F22, F23, F27 | built | your review; D-H; D-I for the rest of F22 |
| 2 | F5, F6, F7, F16, F17, F18 | ~3 days | D-C (F5 only) |
| 3 | F12, F3, F4 | 6–8 days | D-A, D-B |
| 4 | F8, F9, F21 (F20 done) | ~4 days | D-D, D-E |
| 5 | F10, F11, F24 | 1–3 days each | D-F, D-G, live test |

Total: about 4 weeks of focused work.

**Before the pilot,** phases 1 and 2 at least, plus F4's connected-apps page and consent text. Those close every High except F3, and they give people a way to end a bad connection. F3 is the largest piece, and the right place to do it is together with S9.

## 5. Checks that run before any fix

Some findings rest on things the reviewers couldn't run. Running these first may change priorities. All of them use the separate test account, not the pilot:

1. **F14:** does a clone token for bundle A read bundle B? If yes, it becomes Critical. *Still to do: the 10-minute lifetime is built, but this check isn't.*
2. **ID1 and F10:** does Access skip the code within 24 hours, and does `session_duration` change that?
3. **F1:** time a hostile 256 KB page on a deployed Worker. The reviews measured on a laptop. *After phase 1: the fix is measured locally (a few ms per parser); confirm on the test install after deploy.*
4. **F26:** restore a 30 MB bundle under `wrangler dev`.
5. **F11:** is the npm name `10x-wiki` free? You can check this yourself; the reviewers kept the project name off outside services.
