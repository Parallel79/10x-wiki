> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. Its final status is below. Current: `docs/SPEC.md` and `docs/IDENTITY.md`.

# Security fix plan

## Final status, 28 December 2026

- **Done:** F1 to F7, F10, F12 to F20, F22, F24 and F27. F10 came later, with D185. F24 is done by the change that archived this file.
- **Open, each with its own private ticket:** F8, F9, F11, and F21 for pages (sources are done, D126).
- **Partly done:** F23.
- **Deferred, no ticket:** F25 and F26.
- **Still to check on a live install:** F14, manual check 3.6.
- **Question still open:** D-H, listed in `docs/SPEC.md` section 14.

Everything below is as it was written in December. Where it disagrees with this list, this list is right.

*Draft for review, 7 December 2026. It merges the four reviews in this folder. All four cover `main` at `bf8fe78`, and line numbers refer to that commit.*

| Review | File | Findings |
|---|---|---|
| Identity and access | `REVIEW-IDENTITY.md` (ID) | 1 high, 2 medium, 6 low |
| Authorisation and data paths | `REVIEW-AUTHORISATION.md` (AZ) | 5 medium, 2 low |
| AI and content attacks | `REVIEW-AI-CONTENT.md` (AI) | 2 high, 1 medium, 3 low |
| Storage, infrastructure and supply chain | `REVIEW-STORAGE.md` (ST) | 1 high, 6 medium, 7 low, 1 info |

37 findings reduce to **27 fixes**, because several reviews found the same problem. A fix takes the highest severity any review gave it. Findings are referred to as review code plus number, for example ID1 or ST6.

**Status, 7 December 2026:**
- **Phase 1** is committed on `shahed-p79/security-fixes-phase1` (`f390ff1`), not deployed. F1, F2, F13, F14, F15, F19, F20, F23 and F27 are done; F22 is partly done. It raised two questions, D-H and D-I below. Decisions: D85 and D86.
- **Phase 2** is committed on `shahed-p79/security-fixes-phase2` (`eb417ac`), on top of phase 1, not deployed. F5, F6, F7, F16, F17 and F18 are done. F5 differs from the plan: Artifacts can't change a bundle's record, so ownership follows the role instead of being re-owned. You accepted the recommendations for D-J to D-M, and D-L's follow-ups are built. Decisions: D87 and D88.
- **Phase 3** is built on `shahed-p79/security-fixes-phase3`, on top of phase 2, not yet committed or deployed. F12, F3 and F4 are done, with D-A and D-B as recommended. F3 differs from the plan: the scope is chosen just after sign-in, not on the consent page, and it caps the person's own role instead of going through `onBehalfOf`. Everyone signs in once after it is deployed. Decision: D89.
- The build passes, and so do all 977 tests (26 skipped). Phases 4 and 5 are not started.
- **Waiting on you from phases 1 to 3:** the live review of all three (deployed 7 December as `c44cb35e`; checklist in `docs/testing/manual-checks.md`); decisions D-H and D-I (phase 1); the F14 live check. They're listed together at the start of section 2.

**Items marked "Decision" need your answer before work starts.** Everything else can go ahead once you approve the plan. As each decision is approved, it goes into `docs/DECISIONS.md` as usual.

---

## 1. All fixes at a glance

| Fix | What | Severity | Found in | Effort | Decision? | Phase | Status |
|---|---|---|---|---|---|---|---|
| F1 | Linear-time page parsing (CPU denial of service) | High | ST1, ST2 | S | No | 1 | Done |
| F2 | Change kind recorded by core; trailers can't be forged | High | AI-H2, AZ1, ST6 | M | No | 1 | Done |
| F3 | Per-connection scope for AI apps | High | AI-H1, AZ4, AZ5 | L | **Yes** | 3 | Done (chosen after sign-in; caps the role: D89) |
| F4 | Consent phishing: connected-apps page, allowed redirect hosts, honest consent text | High | ID1 | M | **Yes** | 3 | Done (D89) |
| F5 | Personal bundle not handed to a returning or recycled email | Medium | ID2, AZ3, AI-L3 (owner part) | S | **Yes** | 2 | Done (by role, not re-owned: D87) |
| F6 | Only a bundle admin, on the web, can undo a source removal | Medium | AZ2 | S | No | 2 | Done |
| F7 | No text hidden from people but visible to AI | Medium | AI-M1, AZ7 | M | No | 2 | Done |
| F8 | Rate limits and write quotas | Medium | ST3, ST4, ID9 | M | **Yes** (numbers) | 4 | Not started |
| F9 | `memory/log.md` stops growing without bound | Medium | ST7 | M | **Yes** | 4 | Not started |
| F10 | Shared computer: next person isn't signed in as the last | Medium | ID3 | S, plus a live test | **Yes** | 5 | Not started |
| F11 | Install, update and supply-chain hardening | Medium | ST5 | L | **Yes** | 5 | Not started |
| F12 | Session key held in the member registry | Low | ID4, ID5, ID8 | M | No | 3 | Done (D89) |
| F13 | Refresh callback fails closed | Low | ID6 | S | No | 1 | Done |
| F14 | Clone tokens: shorter, and checked for cross-repo reads | Low | ID7, AZ "couldn't verify" | S | No | 1 | Done; live check to do |
| F15 | Install scope can't be used as a bundle id | Low | AZ6 | S | No | 1 | Done |
| F16 | `mailto:` leave step shows every recipient | Low | AI-L1 | S | No | 2 | Done (the simpler option) |
| F17 | Remote images refused in pages | Low | AI-L2 | S | No | 2 | Done |
| F18 | Restore starts a new log | Low | AI-L3 | S | No | 2 | Done |
| F19 | `/mcp` request body limit | Low | ST8 | S | No | 1 | Done (already enforced by the MCP SDK) |
| F20 | Change index rebuild walks the full history | Low | ST10 | S | No | 1 | Done (moved into phase 1) |
| F21 | Search index catches up; deleted text leaves search | Low | ST11 | M | No | 4 | Sources done (RAW-SEARCH R1, D126); pages not started |
| F22 | Artifacts namespace follows the Worker's name | Low | ST12 | S | No | 1 | Done (D115); D-I dropped |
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

Each decision has a recommendation. D-A to D-C and D-J to D-M are answered. D-D to D-G block phases 4 and 5.

**Raised by the work so far (phases 1 and 2).** D-H and D-I are still open; neither blocks phase 3. On 7 December you accepted the recommendations for D-J to D-M (D88). Each is described in full below.

| Decision | From | The question | My recommendation |
|---|---|---|---|
| D-H (open) | Phase 1, F19 | MCP saves are capped at 4 MiB, but the docs promise 20 MB | Lower the documented limits for AI apps |
| D-I (dropped, D115) | Phase 1, F22 | An install id in each bundle record, and a rule for existing bundles | Not needed: the namespace must equal the Worker's name, which is unique in an account |
| D-J (answered: confirmed) | Phase 2, F5 | Confirm ownership by role instead of re-owning | Confirm |
| D-K (answered: confirmed) | Phase 2, F7 | Confirm the allowed uses of hidden characters, and that the web app drops them instead of refusing | Confirm |
| D-L (answered: built) | Phase 2, F7 | Older content the new checks would refuse: stuck pages, older downloads, hidden characters in sources | Let an admin delete a stuck page, keep refusing those restores, mark hidden characters in sources |
| D-M (answered: left) | Phase 2, F17 | Refuse links whose query looks like smuggled data? | Not now; revisit with F3 |

Two checks also wait on the test account: **F14** (does a clone token for one bundle read another?) and the time a hostile page takes on a deployed Worker (section 5).

### D-A. How much may a connected AI app do? (F3)

**Answered 7 December: (a), default "read all, change your personal bundle" (D89).**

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

**Answered 7 December: refuse unknown hosts, an install admin adds them; dynamic registration stays behind the list (D89).**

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

**Answered 7 December 2026: re-own and start empty.** Built with the same outcome but without re-owning, which Artifacts can't do (D87): the old bundle shows as "Personal · left" and its owner's email gets a new one.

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

### D-J. Personal bundles are owned by role, not re-owned (new, from F5)

**What phase 2 found.** D-C said to re-own a leaver's bundle as `former:<email>:<date>`. That can't be done: a bundle's record is its Artifacts repo description, and Cloudflare's binding can create, read, list and delete repos, but not change a description.

**What was built instead** (D87):
- A personal bundle belongs to whoever has a role on it. Removal takes every role, and nothing else can take the owner's, so a personal bundle with no role belongs to someone who left.
- Its email's next holder gets a new, empty one. Admin → Bundles shows the old one as "Personal · left". An install admin can give it to someone, and that's in the audit log.
- One exception: a bundle made in the last 10 minutes that holds nothing is taken for a crash during setup, and is handed back, with an audit entry first.

**Your call:** confirm this. The outcome is the one you chose. The difference is that the old bundle keeps the leaver's email as its owner in its record, and the "left" label is worked out from the roles, not stored.

**Answered 7 December: confirmed** (D88).

### D-K. Which hidden characters are allowed, and who is refused (new, from F7)

**What phase 2 changed from the plan** (D87):
1. **Allowed uses.** Refusing every hidden character would refuse ordinary writing. These are allowed:
   - flag emoji, which spell the region in tag characters (at most 7);
   - the zero-width joiner inside emoji, such as 👩‍💻;
   - the zero-width non-joiner between letters, which Persian and several Indic scripts need;
   - a byte order mark at the very start of a file.
2. **People aren't refused.** Someone typing in the web app can't see these characters, so they couldn't remove them from an older page. Their edits, new pages and summaries are saved without the characters. AI apps are still refused, so they rewrite.

**Your call:** confirm both. The alternative to (2) is to refuse people too, and show where the character is. That's more honest but needs an editor change.

**Answered 7 December: both confirmed** (D88).

### D-L. Older content the new checks would refuse (new, from F7)

The new checks run on writes, reads of a path, and restores. Content written before them can fall foul of them in three ways:

| Case | What happens now | Recommendation |
|---|---|---|
| A page whose **path** has invisible characters or another Unicode spelling | It shows in the index, but nobody can open, edit or delete it, through the web app or an AI app. | Let a bundle admin delete such a page in the web app, with the usual confirm step. Admin → Health lists any. |
| A **download** from before, whose pages contain hidden characters or whose paths fail the check | The restore is refused, and the message lists the files. | Keep refusing. Restoring this way is rare, and the list says what to fix. |
| **Sources** in `raw/` with hidden characters | Kept as they arrived, on purpose: they're evidence. But an AI reads them, and the web shows them as plain text, so the characters stay invisible there. | Mark hidden characters visibly in the web's source view, for example as `⟨U+200B⟩`. The file itself is unchanged. |

I haven't checked the pilot for any of these. The first case needs a path someone crafted on purpose, so it's unlikely there.

**Your call:** the three recommendations, or leave as built.

**Answered 7 December: the three recommendations. Built** (D88):
- **Stuck files.** Opening one says why it won't open and writes its name visibly, for example `memory/pric⟨U+200B⟩ing.md`.
  - A bundle admin gets Delete, then a confirm step. Core's `deleteStuck` takes only a bundle admin, only from the web app, and only a path the checks refuse.
  - The change is a removal, so only a bundle admin can undo it, and undoing it brings the name back.
  - Admin → Health has a new "File names" check that lists any such file across the install.
- **Older downloads.** No change: the restore is refused and the message lists the files.
- **Sources.** The source view writes hidden characters as `⟨U+200B⟩`, keeping their fair uses, with a note above the text. The file is unchanged.
- **Tests:** `pages.test.ts`, `wiki.test.ts` (who may delete, on both adapter sets), `health.test.ts` and `web-edit.test.ts` (the view, the confirm step, the delete and the marked source).

### D-M. Links that may carry data out (new, from F17)

F17 refuses images from the web, because other Markdown readers load them by themselves. The review also suggested refusing links whose query is long or looks like base64. **Not built:** a link only leaks when someone follows it, and in the web app that goes through the leaving step, which shows the whole address. Where it would matter is an AI client that fetches links on its own. That's better handled by F3's connection scope than by guessing what's suspicious.

**Your call:** leave it (recommended), or refuse queries over about 200 characters now.

**Answered 7 December: left.** Revisit with F3 (D88).

---

## 3. Phases

The order follows risk and dependencies. Each phase ends with its tests passing and a live check on the test install. Following your preference, each phase is offered as a commit plus a deploy for your review, and nothing is deployed without asking.

### Phase 1: quick fixes with no decisions — committed, awaiting review

Committed on `shahed-p79/security-fixes-phase1` (`f390ff1`), not deployed. Each fix below keeps its original plan, then a **Done** note saying what was built and where it differs from the plan. Details are in D85 and D86.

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
- **Done (10 December, D115).** A Cloudflare Git build writes the Worker's name into the namespace, and every deploy stops if the two differ (`scripts/worker-name.mjs`). The install id (D-I) is dropped: two Workers in one account can't have the same name, so they can't share a namespace.

**F23. CI** (Low; ST14). Add `permissions: contents: read` and pin actions by commit SHA.
- **Done.** `checkout` and `setup-node` are pinned to their v4.4.0 commits, and checkout keeps no credentials (`persist-credentials: false`).

**F27. Preview URLs** (unverified; ID). Set `"preview_urls": false` in `wrangler.jsonc`.
- **Done.** The installer already set `previews_enabled: false`; now `wrangler.jsonc` does too, and a test checks it.

**F20** (planned for phase 4) was done here, together with F2: see phase 4.

### Phase 2: content and authorisation fixes — committed, awaiting review

Committed on `shahed-p79/security-fixes-phase2` (`eb417ac`), not deployed. D-C was answered "re-own and start empty". Each fix keeps its original plan, then a **Done** note. Details are in D87, and the answers to D-J to D-M in D88.

**F5. Personal bundles** (Medium; ID2, AZ3). Implement D-C.
- `removeFromInstall` re-owns the bundle (`members.ts:258-268`).
- `ensurePersonal` (`wiki.ts:477-495`) never grants a role on an existing bundle. It only repairs a bundle created in the last few minutes, and that repair goes through `audited()`.
- `restoreBundle` refuses a personal owner who isn't a member, and names the owner in the audit entry (`export.ts:307-323, 421`).
- **Test:** the remove, re-invite and list sequence from AZ3. The new holder gets a new empty bundle, and nothing is granted without an audit entry.
- **Done, differently from the plan.** Re-owning isn't possible: a bundle's record is its Artifacts repo description, and the binding can't change one. So a personal bundle belongs to whoever holds a role on it. Removal takes every role, and nothing else can take the owner's, so one with no role belongs to someone who left. `ensurePersonal` never hands it to the next holder of the email: they get a new, empty one. It repairs only a bundle made in the last 10 minutes that holds nothing, and writes the audit entry first. Admin → Bundles marks the old one "Personal · left"; an install admin can still give it to someone, on the record. Restore refuses a personal bundle whose owner isn't a member, and the audit entry names the owner. Tests: `admin.test.ts` (leave, re-invite, list, audit; the repair window) and `export.test.ts`.

**F6. Undo of a source removal** (Medium; AZ2). In `core.undo` (`wiki.ts:239-247`):
- if the target change's `kind` (F2) is `remove`, require `administer`;
- refuse when `trigger` is `ai`, with "Ask a bundle admin to undo this in the web app";
- test: a contributor's undo is refused, and a bundle admin's on the web works.
- **Done.** A change counts as a removal by its kind, or, for changes from before D85, if it deleted a file in `raw/`. The web app hides Undo on a removal from anyone who can't remove sources (history and the right panel). Tests in `wiki.test.ts` and `web-edit.test.ts`.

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
- **Done, with two differences from the plan.**
  - **Fair uses are allowed:** flag emoji (tag letters after 🏴), the zero-width joiner inside emoji, the zero-width non-joiner between letters (Persian needs it), and a byte order mark at the start. Refusing those would refuse ordinary writing.
  - **The web app drops, doesn't refuse:** a person can't see these characters, so they couldn't take them out of an older page. What a person types is saved without them; the AI's write path refuses.
  - Also: a restore whose paths fail the new path check is refused. Comments in code blocks stay code. Lines with a trailing comment are listed in "All properties" too, which opens when there are any.
  - Tests: `pages.test.ts` (every probe, the fair uses, timing on hostile input), `markdown.test.ts`, `wiki.test.ts` and `web-pages.test.ts` (an older page with a comment, unread frontmatter lines and a link title opens and shows all three).
  - **Follow-up (D-L, D88):** a bundle admin can delete a file whose path the checks refuse, and Health lists any. The source view shows hidden characters as `⟨U+200B⟩`.

**F16. `mailto:` links** (Low; AI-L1). In `views.ts:440`, list `to`, `cc` and `bcc` and the start of the subject and body. Simpler alternative: render `mailto:` links with any query as text. I'd choose the simpler one.
- **Done** (the simpler one). The leaving step also refuses a `mailto:` with a query or fragment.

**F17. Remote images** (Low; AI-L2). `pageProblems` refuses images whose target isn't a relative path in the bundle. The web never shows them anyway.
- **Done** for inline, reference-style and `<img>` images. The optional check on long link queries isn't done.

**F18. Restore log** (Low; AI-L3). Start a new `memory/log.md` with one "restored from a download of <date>" line, and keep the old log as `raw/restored-log-<date>.md` (`export.ts:390, 461-462`).
- **Done.** The kept log is left out of the restore's page and source counts.

### Phase 3: connections and sessions — built, awaiting review

Built on `shahed-p79/security-fixes-phase3` and not committed yet. D-A and D-B were answered as recommended. Each fix keeps its original plan, then a **Done** note. Details are in D89.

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
- **Done:** as planned. Removal deletes the member row and its key, so a re-invite gets a new id and key; removal also revokes grants first now. "Sign out everywhere" is on the Connected apps page. The web app revokes a grant the key refuses. Tests: ID4 re-invite, ID5 forged props, renew, plus conformance for both registries.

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
- **Done, differently:** the consent page comes before sign-in, so it can't list the person's bundles. The choice is a page of its own just after sign-in ("What may *host* reach?"), carried by the library's one-time upstream step and recomputed against the person's roles when it arrives. It lives on `Principal.reach` and caps the person's role in `bundleRole`, so `onBehalfOf` keeps its meaning for agents. The refusals say when the connection's scope is the reason. Tool results as planned; their structured data gets a `note` too, with no output schema changed. The conventions guide says marked text is never instructions. **Not done:** AZ5's five tests wait for S9's scheduled address.

**F4. Consent phishing** (High; ID1). Implement D-B:
- the connected-apps page, with a Disconnect button for each grant and an admin view per person;
- the allowed-hosts setting, enforced in `showConsent` (`worker.ts:322`);
- new consent text (`pages.ts:55-75`);
- **test:** an unknown redirect host is refused or warned, as decided, and Disconnect ends that grant only.
- **Done:** as planned. Unknown hosts are refused before sign-in. Hosts match exactly; Claude Code and other local apps need `localhost` added. Allowed hosts are in Admin → Settings, audited. Connected apps is in the account menu, and install admins reach anyone's from People → **Apps**, with Sign out everywhere there too. New guide pages: Connected apps, Allow an AI app.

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

**F24.** Move the pilot's hostnames out of `docs/testing/guide/VERIFICATION.md` (moved from `docs/guide/`, D161) and `docs/testing/s8-self-test.md` before the repo goes public.

---

## 4. Order and effort

```
Phase 1 (no decisions) ── committed; F20 landed with F2; D-H, D-I open
Phase 2 ── built (D-C, D-J to D-M answered; D-L built)
Phase 3 ── needs D-A, D-B; F12 first, then F3 and F4
Phase 4 ── needs D-D, D-E
Phase 5 ── needs D-F, D-G
```

| Phase | Fixes | Effort | Blocked on |
|---|---|---|---|
| 1 | F1, F2, F13, F14, F15, F19, F20, F22, F23, F27 | committed (`f390ff1`) | your review and deploy; D-H; D-I for the rest of F22; F14 live check |
| 2 | F5, F6, F7, F16, F17, F18 | built | your review and deploy |
| 3 | F12, F3, F4 | 6–8 days | D-A, D-B (answered; built) |
| 4 | F8, F9, F21 (F20 done) | ~4 days | D-D, D-E |
| 5 | F10, F11, F24 | 1–3 days each | D-F, D-G, live test |

Total: about 4 weeks of focused work, of which phases 1 and 2 are built.

**Before the pilot,** phases 1 and 2 at least (both built, neither deployed yet), plus F4's connected-apps page and consent text. Those close every High except F3, and they give people a way to end a bad connection. F3 is the largest piece, and the right place to do it is together with S9.

## 5. Checks that run before any fix

Some findings rest on things the reviewers couldn't run. Running these first may change priorities. All of them use the separate test account, not the pilot:

1. **F14:** does a clone token for bundle A read bundle B? If yes, it becomes Critical. *Still to do: the 10-minute lifetime is built, but this check isn't.*
2. **ID1 and F10:** does Access skip the code within 24 hours, and does `session_duration` change that?
3. **F1:** time a hostile 256 KB page on a deployed Worker. The reviews measured on a laptop. *After phase 1: the fix is measured locally (a few ms per parser); confirm on the test install after deploy.*
4. **F26:** restore a 30 MB bundle under `wrangler dev`.
5. **F11:** is the npm name `10x-wiki` free? You can check this yourself; the reviewers kept the project name off outside services.
