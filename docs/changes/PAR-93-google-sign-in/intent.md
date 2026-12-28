# Intent: Sign in with Google ([PAR-93](https://linear.app/parallel79/issue/PAR-93/sign-in-with-google-for-google-workspace-companies))

Author: PM with Shahed | Status: draft | Size: normal | Risk: high (sign-in)

## Problem

People sign in to 10x Wiki with a code Cloudflare emails them. They need a new code on each new device or browser, and again when a web sign-in or AI app connection ends after 30 days. People whose company runs on Google Workspace expect to press "Sign in with Google" instead.

A company can add Google to its own Cloudflare account today, but 10x Wiki works against it:

* Health's deeper check reports Google as a fault.
* **Repair sign-in** puts sign-in back to the email code only, without saying so.
* The sign-in page, the invite text and the guide mention only an emailed code.

Evidence: signing in with emailed codes has been causing friction, and a pilot has raised it too. How many other companies want this is unknown.

## Proposed outcome

* **Admin:** "I followed one guide page, and my team can now sign in with Google. Health says it's fine, and a repair doesn't undo it."
* **Member:** "I chose Google, picked my work account, and I was in. No code."
* **Guest without a company Google account:** "I still sign in with an emailed code."

What we deliver:

1. **A guide page** for an optional step, at install or later: create the Google sign-in client, add Google in Cloudflare, allow it for 10x Wiki, test it, and turn it off again.
2. **Health** accepts the email code alone, or the email code plus Google. It still reports any other login method, and reports a missing email code.
3. **Repair sign-in** keeps Google if it was on, and says which methods are on afterwards. If it can't tell, because the old sign-in app is gone, it says to add Google again.
4. **Wording** on the sign-in page, invites, setup, error messages and guide is true with or without Google.

## Affected users and systems

* Install admins who turn it on, and every member of those installs.
* Web sign-in, AI app connections and Obsidian device sign-in, which all share one sign-in.
* Setup and Repair, Health, the command-line installer and uninstaller, and the guide.

## Constraints

* **Google proves the email; the member list still decides.** A Google account that isn't a member gets nothing. Roles, reach, session length and removal don't change.
* **Identity only.** No access to Drive, Gmail or the company directory. This points to Cloudflare's plain "Google" provider: its "Google Workspace" provider asks a Google admin to authorise viewing group information.
* **Company accounts only.** The guide sets the Google client's audience to Internal, so personal Google accounts are refused. This matters for leavers: someone could hold a personal Google account under their old work address.
* **The email code always stays on**, so a broken Google setup never locks anyone out.
* **10x Wiki never asks for, sees or stores the Google client secret.** The admin enters it in Cloudflare.
* **Installs that don't use Google see no change**, including going straight to the email code.
* **Accepted trade-off:** with both methods on, we expect everyone on that install to see Cloudflare's page for choosing a method, which is one more click for people who use the code. We found no documented way to link straight to Google.
* The first install must not get longer. This step is optional.

**Check first, before the design is written.** None of this has been tried live:

1. Plain "Google" provider with an Internal audience works for a company account and refuses a personal one. Cloudflare's guide for this provider shows only the External audience.
2. Google added by hand in Cloudflare signs a member in to 10x Wiki with no code change.
3. What people see with both methods on, including when "Apply instant authentication" is left on.

If 1 or 2 fails, send this back to Plan. The checks need a test Cloudflare account and a Google Workspace where we can create a client.

## Out of scope

* A form in `/setup` or Settings that sets Google up for the admin.
* Turning the email code off.
* Microsoft 365 or any other provider. Decide after we see whether Google is used.
* Google groups, or adding and removing members from Google.
* Matching Google aliases to a member. People are invited with their main Google address.
* Ending the Cloudflare or Google session on sign-out (known gap, D45).

## Acceptance checks

* An admin who hasn't done it before turns Google on using only the guide page. Record how long it takes.
* A member signs in with Google on the web, connects Claude on the web, and connects Claude on a phone.
* These are refused in plain words: a company account that isn't a member, and a member whose Google address is an alias or differs from the invited one. The message says which email was used.
* A personal Google account is refused.
* Capital letters in the address make no difference. Dots do, because addresses must otherwise match exactly.
* A guest signs in with the email code while Google is on.
* Removing a member who signed in with Google ends their access on the next request.
* Repair keeps Google on. Health is clean before and after.
* With Google wrongly set up, the email code still works.
* On an install without Google, sign-in and Health behave as before.
* Uninstall leaves the company's Google provider in Cloudflare alone.

## Success signal

Two weeks after release, the pilot that asked has Google on, most of its members have used it, and nobody was locked out. If they haven't turned it on, ask why before building the in-app form.

## Open questions

None that block design. The three checks above come first.
