# Spec: Signing out really signs you out (PAR-105)

Status: approved on 2026-12-28, with **Sign out everywhere** added (requirement 14). This touches sign-in, so it is high risk: it was approved on its own, before [plan.md](plan.md) was written.

## What the live checks showed

Run on 2026-12-28 in a real browser, against a live install, with no code change. "The sign-out steps" are the ones in the intent, opened by hand.

| Check | Result |
|---|---|
| Signed in with an emailed code, then **Sign in** again | Straight in, no code asked for. This is the problem |
| "Is anyone signed in?" while signed in | Cloudflare returns a sign-in code to our `/callback` |
| The sign-out steps | Cloudflare returns `login_required` to our `/callback` |
| **Sign in** after that | Cloudflare asks for an email |
| Remembered from another app in the same Cloudflare account | `interaction_required` before the steps, `login_required` after |
| Which `state` comes back (Cloudflare adds one of its own) | Ours |
| An install with Google on | The same `login_required` and our `state`, tested with nobody signed in |

**Not checked:** what Cloudflare's sign-out does to the person's other browsers. Its documentation says it "revokes the user's session across all applications". If that reaches other browsers, they are asked for a code at their next sign-in there. Their 10x Wiki sessions and AI apps are ours, so they carry on.

## Requirements

**Sign out**

1. **Sign out** ends the 10x Wiki session first, as today. Nothing that happens at Cloudflare can undo or delay that.
2. The browser then goes through Cloudflare's sign-out and comes back to our signed-out page, with nothing to press.
3. Only the answer `login_required` counts as signed out of Cloudflare. For any other answer, the page says Cloudflare may still remember the person, and what to do.
4. A sign-in code that comes back during sign-out is thrown away. It is never exchanged, and nobody is signed in by it.
5. If Cloudflare can't be reached, the person has already been told their 10x Wiki session has ended.
6. It works from a page that was open before the update, and without JavaScript.

**Sign in with another email**

7. This button on the not-a-member page goes through the same steps, then on to Cloudflare's sign-in page.
8. If Cloudflare still remembers the person, they see the page from requirement 3 instead of being sent round in a circle.

**Wording**

9. The signed-out page says that someone who used Google on a shared computer should sign out of Google too.

**Sign out everywhere** (added when the spec was approved)

14. Ending every session of your own goes through the same steps in the browser where you press it, from Connected apps or, for an install admin, from their own row under People → Apps. Ending someone else's stays as it is today.

**Unchanged**

10. Someone who hasn't signed out sees no change. Connecting an AI app or Obsidian doesn't ask for an extra code.
11. Membership, roles, reach, removal, session length, stored data and Cloudflare settings don't change. No Repair is needed.
12. A sign-in under way in another tab isn't confused with a sign-out.

**Documents**

13. The guide no longer calls this a known gap. It says that Sign out also ends other company apps' Cloudflare sign-in, and that Google can stay signed in.

## Design

### The steps

1. `POST /sign-out` ends the session and clears its cookie, as today. It sets a sign-out cookie (`HttpOnly`, `Secure`, `SameSite=Lax`, 10 minutes) holding a random value.
2. It answers with a short page that moves on by itself to Cloudflare's sign-out. That address carries our sign-in address with `prompt=none` as the place to go next, and the random value as `state`.
3. Cloudflare clears its session and comes back to `/callback`.
4. If `state` matches the sign-out cookie, `/callback` treats it as a sign-out: it clears the cookie, reads only the answer, and goes to the signed-out page. Every other visit to `/callback` works as it does today.

**Why a page in step 2, not a redirect:** browsers limit where a form's redirects may go. D44 listed Cloudflare's address on every page for this. A page that was open before the update wouldn't have it, so its **Sign out** would seem to do nothing. The Connect page already moves on this way (D179). It also covers requirement 5, because it is on screen if Cloudflare doesn't answer.

**Sign in with another email** is a new address, `/sign-in/another`, which starts at step 2 and goes on to `/sign-in/start`.

**Sign out everywhere** ends every session as today, clears this browser's cookie, and goes to `/signing-out`, which starts at step 2. That address does nothing for someone who is still signed in: it sends them home, so a link to it can't claim they are signed out.

**If the sign-out cookie is missing** (blocked, or older than 10 minutes), `login_required` and `interaction_required` still end on the page from requirement 3, not on "This sign-in link no longer works". We only ask Cloudflare that question when signing out.

### Identity interface (a core interface change)

`signOutUrl` was added in D44 and no adapter has provided it since D45. It took an address on our site to come back to, which Cloudflare refuses. It changes to take what a sign-in takes (the callback address, `state` and code challenge) and to return the full address for step 2. It stays optional: a provider without it goes straight to the signed-out page.

The Cloudflare adapter provides it again, and says which answers mean signed out, so the Worker doesn't need to know Cloudflare's words. Core, storage and the other adapters aren't touched. D44's extra address in every page's security header is removed, because nothing needs it.

### Screens

Text only. The layout doesn't change.

| Where | Today | New |
|---|---|---|
| On the way to Cloudflare | (none) | **Signing you out…** "You're signed out of 10x Wiki. Now signing you out of Cloudflare…" Button: **Continue** |
| Signed out | "Sign in again to carry on. Your memory banks are as you left them." | The same, plus: "On a shared computer? If you signed in with Google, sign out of Google too." |
| Cloudflare may still remember | (none) | **You're signed out of 10x Wiki** "Cloudflare may still remember you in this browser. On a shared computer, close every browser window before someone else uses it." Buttons: **Try again**, **Sign in** |
| On the way to Cloudflare, for another email | (none) | **Signing you out of Cloudflare…** "So you can sign in with another email." Button: **Continue** |
| Cloudflare may still remember, for another email | (none) | **Cloudflare may still remember you in this browser** "So it may sign you in with the same email again. On a shared computer, close every browser window before someone else uses it." Buttons: **Try again**, **Sign in** |

The last two rows were added after the review, and Shahed hasn't approved their words yet. **Sign in with another email** can be reached while a 10x Wiki session is still open, so those pages must not say it has ended.

The Google line shows on every install, because the Worker doesn't know whether Google is on (PAR-93).

### Documents

- **Guide:** sign in and out, troubleshooting signing in, security and privacy, limits, coming later, and sign in with Google.
- **Other:** `docs/SPEC.md` sections 2.2 and 5, `docs/IDENTITY.md`, `docs/UI-SPEC.md`, a new decision that closes D45, and a new section in the manual checks.

## Acceptance checks

| Check | How | Requirement |
|---|---|---|
| Sign out revokes the session before anything goes to Cloudflare | Automated | 1, 5 |
| The address for step 2 is exactly right, and the page moves on without JavaScript | Automated | 2, 6 |
| `login_required`, `interaction_required`, another error, and a code each end on the right page | Automated | 3 |
| A returned code is never exchanged and creates no session | Automated | 4 |
| Wrong or missing `state`; a sign-in in another tab during sign-out | Automated | 12 |
| Sign in with another email, both outcomes | Automated | 7, 8 |
| Sign out everywhere: your own, an admin's own row, and someone else's | Automated | 14 |
| A provider without `signOutUrl`, and an install not set up yet | Automated | 2 |
| Existing sign-in, AI app, Obsidian, membership and removal tests pass | Automated | 10, 11 |
| Wording, with screenshots at 1280 and 390 px | Automated and by eye | 3, 9 |
| Sign out, then sign in: a code is asked for; with Google on, both choices show | Live | 2 |
| A second member signs in after the first signs out, and sees only their own memory banks | Live | 2 |
| The same, connecting an AI app instead | Live | 2 |
| Sign out on a phone (iPhone Safari and Android Chrome) | Live | 2, 6 |
| A link to a memory bank still lands there after signing in | Automated and live | 10 |
| Sign out in one browser, then look at a second browser | Live, record what happens | 10 |

## Concerns

- **Relies on something undocumented.** Cloudflare's documentation doesn't mention `prompt=none`, though it is part of the OpenID Connect standard and Cloudflare answers it correctly. If that stops, people are still signed out of 10x Wiki, but may be left on a Cloudflare page. A live check before each release catches it.
- **Security, false reassurance:** the plain signed-out page can be opened by typing its address, as today, but only by someone who isn't signed in: anyone else is sent home. Our own flow shows it only after `login_required`.
- **Security, forced sign-out:** another site could link to `/sign-in/another` and end someone's Cloudflare session. It can already do that with Cloudflare's own address. It can't end a 10x Wiki session, because `POST /sign-out` still refuses other sites.
- **Security, addresses:** the sign-out address carries no email and no token. The random value works once, in that browser.
- **Google stays signed in.** The next person could choose Google and get in as the previous person. We can only warn about it.
- **Compatibility:** no stored data or settings change, so rolling back is a revert.
- **Permissions, licence and cost:** nothing new.

## Questions for Shahed

None open. Answered on 2026-12-28:

1. Sign out everywhere is included, for the browser where it's pressed.
2. The wording in the table is right.
