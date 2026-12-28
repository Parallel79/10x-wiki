# Intent: Signing out really signs you out ([PAR-105](https://linear.app/parallel79/issue/PAR-105/signing-out-of-10x-wiki-doesnt-end-cloudflares-remembered-sign-in-up))

Author: PM with Shahed | Status: draft | Size: normal | Risk: high (sign-in)

## Problem

After someone signs out of 10x Wiki, Cloudflare Access still remembers them in that browser for up to 24 hours. The next **Sign in** → **Continue** lets them straight back in, without asking for a code or offering Google.

* **On a shared computer,** the next person can be signed in as the previous one. They can also connect an AI app that holds the previous person's access.
* **It confuses people.** With Google on, someone goes straight in and thinks the emailed code has been turned off.
* **"Sign in with another email"** on the not-a-member page has the same limit: it can send the person back with the same address.

It happens with the emailed code and with Google. It is a known gap (D39, D44, D45), not something [PAR-93](https://linear.app/parallel79/issue/PAR-93/sign-in-with-google-for-google-workspace-companies) introduced.

**Evidence:** our own security review rated it Medium (identity review, finding 3, 2026-12-07), and it confused us in the [PAR-93](https://linear.app/parallel79/issue/PAR-93/sign-in-with-google-for-google-workspace-companies) live checks on 2026-12-27. No pilot has reported it. How many people use shared computers is unknown.

## Proposed outcome

* **Next person on a shared computer:** "I pressed Sign in and had to choose how to sign in. I wasn't let in as someone else."
* **Person signing out:** "The page told me I'm signed out, and what to do about Google if this is a shared computer."
* **Person with the wrong email:** "I pressed Sign in with another email, and I could use another email."

What we deliver:

1. Pressing **Sign out** ends the 10x Wiki session and Cloudflare's remembered sign-in straight away, then shows our "You're signed out" page. The next sign-in in that browser starts fresh, whether it's the web app, an AI app or Obsidian.
2. **Sign in with another email** always starts fresh.
3. The signed-out page says, in plain words, that Google may still be signed in on this computer.
4. The guide stops calling this a known gap, and the workaround entries are corrected.

## Affected users and systems

* Everyone who signs in through the browser.
* Sign out, sign-in, the not-a-member page, and the sign-in step for AI apps and Obsidian.
* The guide: sign in and out, troubleshooting, security and privacy, limits, coming later, sign in with Google. Also docs/IDENTITY.md.

## Constraints

* **Works on every install as it is.** No new Cloudflare setting and no Repair needed. Updating is enough.
* **No Cloudflare error page or dead end.** That is why the last attempt was removed (D45).
* **People who haven't signed out see no change.** Their 30-day sign-in and connected AI apps carry on, and connecting an AI app doesn't ask for an extra code.
* **Order (decided 2026-12-28):** start after [PAR-93](https://linear.app/parallel79/issue/PAR-93/sign-in-with-google-for-google-workspace-companies) has merged to main. Both change sign-in and the same guide pages.
* Members, roles, reach and removal don't change. Access must not go in front of `/mcp`.
* **Accepted trade-off:** Sign out also signs the person out, at once, of other company apps that use the same Cloudflare sign-in. Cloudflare has no sign-out for one app. The guide says so.

## Approach (decided by Shahed, 2026-12-28)

When someone presses **Sign out**:

1. 10x Wiki ends its own session.
2. The browser goes through Cloudflare's sign-out, which clears its remembered sign-in.
3. Cloudflare passes the browser to our sign-in address on its team domain, with a standard "is anyone signed in?" request (`prompt=none`).
4. Cloudflare answers `login_required` to our `/callback`, with our own `state`, and we show "You're signed out".

The whole chain worked in test requests on 2026-12-28 with nobody signed in. Cloudflare's documentation doesn't mention `prompt=none`, so it could change without notice.

**Check first, before the design is written:**

1. Run the chain in a real browser with someone signed in. It ends on our signed-out page, and Cloudflare no longer remembers them.
2. Sign in again: Cloudflare asks for a code, or shows the choice when Google is on.
3. See whether Cloudflare's sign-out also affects the person's other browsers and devices.

If 1 or 2 fails, send this back to Plan.

## Out of scope

* Signing people out of Google itself. We can only tell them.
* People who close the browser without pressing Sign out.
* Changing how long a 10x Wiki sign-in lasts, or the account-wide Cloudflare session.
* Sign out everywhere, which ends 10x Wiki access on other devices. It doesn't clear Cloudflare's memory there.

## Acceptance checks

* Sign out, then sign in: a code is asked for. With Google on, both choices show.
* After one person signs out, a second member signs in with their own email in the same browser and sees only their own memory banks.
* The same holds when the second person connects an AI app instead of opening the web app.
* "Sign in with another email" lets the person use another email.
* Someone who has not signed out connects an AI app exactly as before.
* Links to a memory bank still land there after signing in.
* If the Cloudflare step fails, the 10x Wiki session has still ended. If Cloudflare still remembers the person, our page says so and doesn't claim they are fully signed out.
* It works on a phone, and on an install without Google.

## Success signal

Two weeks after release, sign-out passes the shared-computer check on a live install, and nobody has reported being let in as someone else or getting stuck while signing in. No one has reported this from a pilot, so silence alone proves little.

## Open questions

None that block design. The three checks above come first.
