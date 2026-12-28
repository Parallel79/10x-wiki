# Plan: Signing out really signs you out (PAR-105)

Status: approved on 2026-12-28.

Builds [spec.md](spec.md). R1 to R14 are its requirements.

One pull request, this one. No code until this plan is approved.

## Files that change

| File | Change |
|---|---|
| `packages/interfaces/src/identity.ts` | `signOutUrl` takes what `signInUrl` takes. New optional `signOutAnswer`, which reads what came back: signed out, still remembered, or not an answer to our question |
| `packages/adapters/cloudflare-access/src/index.ts`, `index.test.ts` | Provides both. Replaces the D45 test that says there is no sign-out |
| `apps/worker/src/web.ts` | The sign-out cookie: make, read and clear it |
| `apps/worker/src/worker.ts` | `POST /sign-out`, `/signing-out`, `/sign-in/another`, `/callback`, `/signed-out`; clears the cookie after Sign out everywhere |
| `packages/surfaces/web/src/views.ts` | The three pages in the spec's table |
| `packages/surfaces/web/src/connections.ts` | Sign out everywhere, your own: go to `/signing-out` |
| `packages/surfaces/web/src/respond.ts`, `context.ts`, `views.ts`, `index.ts` | Remove D44's extra address from the security header |
| `apps/worker/src/web-session.test.ts`, `web-pages.test.ts`, `web-help.test.ts` | See steps 2 to 4 |
| `apps/worker/src/dev-screens.ts` | Added while building: the local stand-in for Cloudflare's sign-out, so the steps can be tried in a real browser without an install |
| Eight guide pages, `llms-full.txt` | See step 5 |
| `docs/SPEC.md` 2.2 and 5, `docs/IDENTITY.md`, `docs/UI-SPEC.md`, `docs/DECISIONS.md`, `docs/testing/manual-checks.md`, `docs/RELEASING.md` | See step 6 |

Not touched: core, storage, the member registry, MCP, the sync API, setup, Repair, Health, the command line, and how AI apps connect.

## Order of work

### Step 1. The adapter

1. Failing tests first: the exact sign-out address, with every value encoded once and `prompt=none` inside the address to go on to; and each answer (`login_required`, `interaction_required`, another error, a code, nothing).
2. Change the interface, then the adapter. `login_required` alone means signed out.

**Done when:** the adapter tests pass and the build type-checks.

### Step 2. Sign out

1. Failing tests first, through the whole Worker:
   - the session is revoked and its cookie cleared before the page goes out, even when the identity provider isn't set up;
   - the page moves on by itself, has a **Continue** link, and holds no script;
   - `/callback` with a matching `state`: each answer ends on the right page, the cookie is cleared, and a code is never sent to the token endpoint;
   - a wrong `state`, no cookie, and an expired cookie;
   - a web sign-in and an AI app's sign-in under way in the same browser both still finish.
2. Add the cookie, the page and the `/callback` branch. The branch runs before the library reads `state`, and only when the cookie matches.
3. `/signed-out` shows the plain page, or the "may still remember" page.

**Done when:** R1 to R6, R9 and R12 pass.

### Step 3. Another email, and Sign out everywhere

1. Failing tests first: `/sign-in/another` for both outcomes; both not-a-member pages link to it; `/signing-out` when signed out and when still signed in; Sign out everywhere from Connected apps, from an admin's own row, and for someone else.
2. Build them on step 2's function.

**Done when:** R7, R8 and R14 pass.

### Step 4. Remove what D44 left

1. Take the extra address out of the security header code, and remove or replace the four D44 tests that check it.
2. Every web page's header now lists only our own site as a place for forms.

**Done when:** the header tests pass, and nothing outside `docs/` mentions `signOutOrigin`.

**Tests edited:** only those that check the D44 and D45 behaviour, the changed words, or where Sign out everywhere goes. All other sign-in, AI app, Obsidian, membership and removal tests pass **unedited** (R10, R11).

### Step 5. Guide

| Page | Change |
|---|---|
| `web/sign-in-and-out.md` | What Sign out now does, the new pages, other company apps, and Google |
| `web/connected-apps.md` | Sign out everywhere also signs this browser out of Cloudflare |
| `troubleshooting/signing-in.md` | The two "known gap" entries become true; a new entry for "Cloudflare may still remember you" |
| `troubleshooting/connecting-your-ai.md` | Added after review: steps a non-member can follow |
| `security-and-privacy.md`, `limits.md` | The shared-computer line; Cloudflare's 24 hours apply only if you don't sign out |
| `coming-later.md` | Remove the line about signing out of Cloudflare |
| `install/sign-in-with-google.md` | The two lines about going straight in, and shared computers |

Then rebuild `llms-full.txt`.

**Done when:** R13 passes, and a search of the guide finds nothing that is no longer true.

### Step 6. Decision and documents

1. One decision that closes D45: the steps, why a page and not a redirect, what counts as signed out, and that `prompt=none` isn't documented by Cloudflare. It takes the next free number on `main` that day. It became D185, and the manual checks section 27, after #73 merged first.
2. SPEC 2.2 and 5, IDENTITY.md and UI-SPEC.
3. A new section in the manual checks with every live check in the spec, and the sign-out check marked "before each release".

**Done when:** `check-spec` and `check-docs` pass.

### Step 7. Review

1. A fresh agent that didn't write the code reviews the diff against the spec, this plan and security. Important findings are fixed.
2. The pull request maps each acceptance check to its evidence, with screenshots of the three pages at 1280 and 390 px.

**Reviewed on 2026-12-28.** Three Important findings, all fixed: pages that could say "You're signed out" to someone still signed in; the AI app test didn't share a browser with the sign-out; the guide gave non-members steps they couldn't follow. Six minor ones are fixed too. `web-help.test.ts` needed no change.

**Done when:** the proof output is pasted, nothing Important is open, and the ticket is In Review.

### Step 8. Live checks, with Shahed, before merging

Merging to `main` changes the live install, so these run first on a test install with Google on. I ask before deploying the branch there.

1. **First:** press **Sign out** for real, on a computer and on a phone, then sign in again.
2. A second member signs in after the first, in the web app and by connecting an AI app.
3. Sign in with another email, and Sign out everywhere.
4. Look at a second browser after signing out in the first, and record what happens.

They need Shahed for the codes, a second member's email, and a phone.

**Done when:** 1 to 3 pass and 4 is written down.

**Result, 2026-12-28:** Shahed reported that all passed, and that the second browser stayed signed in to 10x Wiki. Whether Cloudflare asks that browser for a code at its next sign-in is still to be written down (27.9).

## Risks and how to roll back

| Risk | What we do |
|---|---|
| Cloudflare stops answering `prompt=none` | People are still signed out of 10x Wiki. The check before each release finds it. The fallback is a link to Cloudflare's own sign-out page |
| The `/callback` change breaks a sign-in | It acts only when the sign-out cookie matches. The existing sign-in tests stay unedited |
| Phones treat the page that moves on by itself differently | The page has a **Continue** link, and step 8 tries both kinds of phone |
| Clashes with the skills library work (#73) | Merge `main` again before review |

**Roll back:** revert the merge through a pull request. No stored data, settings or cookies need converting.

**After the merge:** nobody is signed out and no setting changes.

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
