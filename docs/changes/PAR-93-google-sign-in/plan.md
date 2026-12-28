# Plan: Sign in with Google (PAR-93)

Status: approved on 2026-12-27.

Builds [spec.md](spec.md). R1 to R18 are its requirements.

One pull request, this one. No code until this plan is approved. The change is small and its parts depend on each other: Health and Repair must agree, and the guide describes both.

## Files that change

| File | Change |
|---|---|
| `packages/adapters/cloudflare-api/src/api.ts` | `identityProviders()` returns only id, name and type |
| `packages/adapters/cloudflare-api/src/install.ts` | `createSignIn` carries Google over, makes the new app before deleting the old one, and returns which methods are on; `inspectSignIn` accepts the code, or the code and Google |
| `packages/adapters/cloudflare-api/src/install.test.ts` | Health and Repair cases |
| `apps/worker/src/setup.ts`, `setup.test.ts` | Pass the methods to the result page |
| `apps/worker/src/ops.ts`, `health.test.ts` | Labels, and the new Health cases end to end |
| `apps/worker/src/worker.ts`, `web-session.test.ts` | "Sign-in was cancelled or didn't finish."; the button text |
| `packages/surfaces/web/src/views.ts`, `forms.ts`, `setup-views.ts`, `help.ts` | The spec's wording table; a help link to the new guide page |
| `apps/cli/src/install.ts`, `texts.ts`, and the install and uninstall tests | Wording; a re-run keeps Google; uninstall leaves it |
| `docs/guide/install/sign-in-with-google.md` | New |
| Guide pages that mention the code, `llms.txt`, `llms-full.txt`, `index.md` | See step 5 |
| `docs/SPEC.md` 2.2 and 5, `docs/IDENTITY.md`, `docs/DECISIONS.md`, `docs/testing/manual-checks.md` | See step 6 |

Not touched: core, interfaces, the Access sign-in adapter, the member registry, MCP, and the installer page's wording, which only covers a first install.

## Order of work

### Step 1. Bring the branch up to date

Merge `main`, install packages, and run the full proof below before changing anything.

**Done when:** the proof passes on unchanged code, or any failure that was already there is written down.

**Done:** the branch's code was the same as `main` at 83521c6, where CI passed the whole proof. The full suite runs in CI on each push; the affected files also run locally.

### Step 2. Health

1. Failing tests first, one per case: code only; code and Google; Google only; Google Workspace; every method; another method; and instant sign-in on or off for the first two.
2. `identityProviders()` picks out id, name and type.
3. `inspectSignIn` sorts the allowed methods by type (`onetimepin`, `google`, anything else) and gives the spec's messages. "Straight to the email code" passes without judging when Google is on.

**Done when:** R1 to R4 and R11 pass in the adapter, Admin → Health and `doctor`, and a test shows a secret in Cloudflare's answer reaches no result, page or log.

**Changed while building:** one line of an existing Health test expected "Straight to the email code" to be judged on an app that accepts every method. R4 says it isn't, so that line was updated.

### Step 3. Repair

1. Failing tests first: Google is kept; other methods are dropped and named; the code is always on; no old app; an old app that accepted every method; two leftover apps.
2. In `createSignIn`: list our old apps; keep the ids that still exist and are type `google`; make the new app; then delete the old ones.
3. Return `methods`: whether Google is on, the names dropped, and whether there was an old app.
4. Failure tests: making the new app fails, so the old one is still there and working; deleting the old one fails, so the next repair keeps Google and leaves one app.
5. The command-line installer uses the same function. Test that a re-run on an install with Google changes nothing, and that a re-run fixing something else keeps Google.

**Done when:** R5 to R10, R16 and R18 pass. The existing first-install tests pass **unedited**, which shows a new install is set up exactly as before.

### Step 4. Wording

1. The spec's wording table, and the command-line text that says a code is emailed. First setup keeps its wording.
2. The Repair result names the methods that are on, what was dropped, and, when there was no old app, how to turn Google on again.
3. Search `apps` and `packages` for every mention of the code. Each one left must be true on every install.
4. Screenshots at 1280 and 390 px, before and after: sign-in, invite, `/setup` already set up, Repair result.

**Done when:** R12 and R13 pass, and the screenshots are in the pull request. Only the tests that check the changed words are edited.

### Step 5. Guide

1. Write `install/sign-in-with-google.md` in the usual page format, with the order in the spec. It states the release it needs, gives both addresses to copy, and says never to paste the secret into 10x Wiki or an AI chat.
2. Its error list: `redirect_uri_mismatch`; a personal account refused; "isn't a member" because of an alias; Google not offered; Google missing after a repair on an older release.
3. Link it from the guide's index, Set up sign-in, Repair sign-in, Check health and Brand the sign-in page.
4. Make these true either way: get-started; index; before-you-begin; what-it-costs; security-and-privacy; install-with-your-agent; sign-in-and-out; use-it-on-your-phone; invite-someone; the Claude, ChatGPT, Obsidian, other-apps and reconnect pages; the sign-in and setup troubleshooting pages.
5. Rebuild `llms-full.txt`.

No screenshots of Google's or Cloudflare's screens: they change often and would show account details. The steps use the exact labels instead.

**Done when:** R14 and R15 pass, and a search of the guide finds no line that is untrue with Google on.

### Step 6. Decision and documents

1. One decision: guide first, no in-app form; Cloudflare's plain Google provider; Internal audience; the code always on; new app before old. Use the next free number on `main` that day (D182 is free now, and other work may take it).
2. SPEC 2.2 and 5, and IDENTITY.md: who proves the email, the setup steps, and Health's rules.
3. A new section in the manual checks, with every live check in the spec.

**Done when:** `check-spec` and `check-docs` pass.

### Step 7. Review

1. A fresh agent that didn't write the code reviews the diff against the spec, this plan and security. Important findings are fixed.
2. The pull request maps each acceptance check to its evidence, and lists what is still to be tried live.

**Reviewed on 2026-12-27.** Four Important findings, all fixed: the command line didn't link to the guide page (R9); Health implied a Google button it can't see; a troubleshooting row was wrong for an app that accepts every method; some wording had no test.

**Done when:** the proof output is pasted, nothing Important is open, and the ticket is In Review.

### Step 8. Live checks, with Shahed, before merging

Merging to `main` changes the live install, so these run first on a test install, with this branch deployed there. I ask before that deploy.

1. **First:** with Google on, run Repair sign-in. It passes, Google is kept, and one sign-in app is left. This also proves Cloudflare allows two apps with the same name for a moment.
2. Health is clean before and after.
3. The other live checks in the spec: Claude on the web and on a phone; a non-member; an alias; a personal account; a wrong Google secret; removing a member.
4. Someone new to it follows the guide page alone. Record the time.

**Done when:** 1 to 3 pass. Check 4 may follow the merge if nobody is free, and must be done before the release.

## Risks and how to roll back

| Risk | What we do |
|---|---|
| Cloudflare refuses a second app with the same name | Step 8 finds it before the merge. Fallback: delete first, as today, and if making the new app fails, say on the page that Google must be turned on again. That weakens R10, so I'd ask for approval first |
| Repair breaks sign-in on the test install | Run Repair again. It needs only a Cloudflare token, not a sign-in |
| A changed word breaks a link or a test elsewhere | The full proof, and the search in step 4 |
| Clashes with the skills library work | It changes other screens. Merge `main` again before review |

**Roll back:** revert the merge through a pull request. No stored data or format changes, so nothing needs converting. Google keeps working on installs that have it. With the old code back, Health reports it and Repair removes it, as today.

**After the merge:** no setting changes on the live install, and nobody signs in again.

## Proof

Real output is pasted in the pull request for:

```
npm run build
npm test
npm run check:licensing
node scripts/check-spec.mjs origin/main
node scripts/check-docs.mjs origin/main
```

Two tests can time out when the whole suite runs (the health-check HT1 and the linear-time markdown test). If one does, I run the suite again and say so. Their limits stay as they are.
