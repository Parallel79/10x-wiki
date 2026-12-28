# Spec: Sign in with Google (PAR-93)

Status: waiting for approval. This touches sign-in, so it is high risk: `plan.md` is written only after this is approved.

## What the live checks showed

Run on 2026-12-27 on a test install running 0.6.2, with no code change. Google was added by hand in Cloudflare.

| Check | Result |
|---|---|
| A company Google account signs in | Works. Cloudflare's own test showed it receives a name and an email, no groups |
| What Google is asked for | `openid email profile` only, read from the live sign-in page |
| A personal Google account | Refused. **To confirm:** who refused it (see Questions) |
| What people see with both methods on | One Cloudflare page with a **Google** button and the email box together |
| The email code, with Google on | Works |
| Installs in the same Cloudflare account where Google isn't ticked | Unchanged: the email box only |

This is better than the intent expected. People who use the emailed code get **no extra click**. Only the web sign-in was tried: connecting an AI app through Google is an acceptance check below.

## Requirements

**Health** (Admin → Health with a token, and `npx 10x-wiki doctor`)

1. Login methods are correct when they are the email code alone, or the email code and Google. Health says which.
2. A missing email code is a fault, even when Google is on. The message says guests can't sign in, and that a broken Google setup would lock everyone out.
3. Any other method is a fault, as is an app that accepts every method in the account. Cloudflare's "Google Workspace" provider counts as another method, and its message says to use "Google" instead.
4. "Straight to the email code" is checked only when the email code is the only method.

**Repair sign-in** (`/setup?repair=1`, and re-running the command-line installer)

5. If Google was ticked on the sign-in app being replaced, it is ticked on the new one.
6. The email code is always ticked on the new app.
7. No other method is carried over. If one was dropped, the result says so.
8. The result names the methods that are on.
9. If there was no old sign-in app to read, the result says that Google, if it was used, has to be turned on again, and links to the guide page.
10. A repair that fails part-way doesn't lose the Google setting: running it again still keeps Google.

**Privacy and secrets**

11. 10x Wiki never asks for the Google client secret, and never logs, shows or stores anything from a login method except its id, name and type.

**Wording**

12. The sign-in page, invites, setup pages, "Sign-in didn't work" and installer text are true with or without Google.
13. When someone isn't a member, the page still names the email that was used.

**Guide**

14. A new page, "Let people sign in with Google", covers setting it up, testing it, turning it off and fixing common errors. It is optional and isn't a step in the install.
15. Every guide page that mentions the emailed code is true with or without Google.

**Unchanged**

16. A new install gets the email code only, and people go straight to it.
17. Membership, roles, reach, session length, removal and the sign-in protocol don't change.
18. Uninstall never deletes a Google provider.

## Design

### Cloudflare adapter (`packages/adapters/cloudflare-api`)

- **Reading methods:** `identityProviders()` keeps `id`, `name` and `type`, and drops the rest of Cloudflare's answer where it arrives. Cloudflare's docs don't say whether that answer can include the client secret (requirement 11).
- **Making the app:** before replacing anything, `createSignIn` reads which methods the old app allowed and keeps those of type `google`. The new app allows the email code plus those.
- **Order:** the new app is made first, then the old one is deleted. Today it is the other way round, so a failure in between would lose the setting (requirement 10). If two are left over, the next repair keeps Google if either had it, and removes both.
- **Instant sign-in:** `auto_redirect_to_identity` stays on for the email code alone and is off when Google is on. Cloudflare recommends it only for a single method.
- **An app that accepted every method** is repaired to the email code only. Nobody chose Google for 10x Wiki in that case, and the result says so.

The Worker, the installer page and the command line all use these functions, so each gets the fix once.

### Screens

The Worker doesn't know whether Google is on, and it shouldn't: a stored copy would go stale when someone changes Cloudflare. So the same words are used everywhere.

| Where | Today | New |
|---|---|---|
| Sign-in page | "Use your work email. We'll send you a one-time code to confirm it's you." | "Use your work email. On the next page, get a one-time code, or choose Google if your company has turned it on." |
| Sign-in page, small text | "…and Cloudflare Access sends the code." | "…and Cloudflare Access checks it's you." |
| Button | Continue with email | Continue |
| Invite | "They sign in with that email and a one-time code." | "They sign in with that email." |
| Sign-in didn't work | "Sign-in was cancelled, or the code didn't arrive." | "Sign-in was cancelled or didn't finish." |
| `/setup`, already set up | "People sign in with a code Cloudflare emails them." | Adds "or with Google, if you turned it on in Cloudflare" |
| Repair, done | "Cloudflare emails you a code." | Names the methods that are on |

First setup keeps its wording: it always sets up the email code. Layout doesn't change.

### Guide

- **New:** `install/sign-in-with-google.md`, added to `llms.txt`. In order: find your Cloudflare team name; create the Google client with audience **Internal**; add **Google** (not "Google Workspace") in Cloudflare; press **Test**; tick Google on the 10x Wiki app and keep One-time PIN; sign in. Then how to turn it off.
- **Its error list includes** `redirect_uri_mismatch`, which came up in our own test. The page gives both addresses to copy.
- **It says plainly:** invite people with their main Google address, because aliases don't match; removing someone in 10x Wiki is still what ends their access; other Cloudflare apps that accept every login method will offer Google too.
- **Changed:** the sign-in, connect, invite, setup, repair, health, troubleshooting, security, cost and phone pages that mention the code.

### Documents

`docs/SPEC.md` sections 2.2 and 5, `docs/IDENTITY.md`, a new decision in `docs/DECISIONS.md`, and a new section in `docs/testing/manual-checks.md`.

## Acceptance checks

| Check | How | Requirement |
|---|---|---|
| Health: code only, code and Google, Google only, Google Workspace, every method, another method | Automated | 1 to 4 |
| Repair keeps Google, drops others, always adds the code, names the methods | Automated | 5 to 8 |
| Repair with no old app says to turn Google on again | Automated | 9 |
| Repair fails after the new app is made, or while making it; a second repair keeps Google | Automated | 10 |
| A provider answer holding a secret: it reaches no result, page or log | Automated | 11 |
| Sign-in, invite, setup and error text | Automated, with screenshots at 1280 and 390 px | 12 |
| New install: same app settings as today | Automated | 16 |
| Existing sign-in, membership, removal and address-matching tests pass unchanged | Automated | 13, 17 |
| Uninstall leaves a Google provider in place | Automated | 18 |
| Google on, then Repair, then Health, on a test install | Live | 1, 5, 8 |
| Connect Claude on the web, and on a phone, signing in with Google | Live | 17 |
| Refused in plain words: a company account that isn't a member; an alias of a member | Live | 13 |
| A personal Google account is refused by Google | Live | 14 |
| With a wrong Google secret, the email code still works | Live | 6 |
| Remove a member who signed in with Google: their next request is refused | Live | 17 |
| Someone new to it turns Google on from the guide alone; record the time | Live | 14 |

## Concerns

- **Security, audience:** if an admin sets the Google audience to External, any Google account can reach our member check. Non-members are still refused, but someone who left could hold a personal Google account under their old work address and stay a member until removed. We can't read this setting, so the guide has to carry it.
- **Security, trust:** 10x Wiki trusts the email Cloudflare passes on, as it does today. With Google on, that means trusting Google's account for the address too.
- **Compatibility, connecting apps:** our Connect page allows a redirect to Cloudflare but not on to Google. Showing Cloudflare's page first avoids that, which is one more reason to turn instant sign-in off when Google is on.
- **Compatibility, two apps at once:** making the new app before deleting the old one assumes Cloudflare allows two with the same name for a moment. To be tested live before release. If it doesn't, the plan falls back to today's order with the setting carried through a retry.
- **Existing installs:** nothing changes until an admin ticks Google. Installs older than this release keep the old behaviour: Health reports Google, and Repair removes it. The guide page says which version it needs.
- **Shared computers:** Google can also stay signed in after Sign out, in addition to the known 24-hour gap (D45). The guide says so.
- **Permissions:** no new Cloudflare token permissions.
- **Licence and cost:** no new dependency or paid service.

## Questions for Shahed

1. In the live check, **who refused the personal Gmail account**: Google, Cloudflare or 10x Wiki? If it was Google, the Internal audience is proven. If it was 10x Wiki, the audience is probably External: please set it to Internal and try both accounts again. The design relies on this.
2. The button changes from "Continue with email" to **"Continue"** on every install, including those without Google. Is that fine?
