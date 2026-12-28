# Check health

**Who this is for:** install admins who want to know whether everything works, or why something doesn't.
**Role needed:** install admin.

This checks the install itself. To check a memory bank's pages (broken links, duplicates, pages out of date), see [Check a memory bank](../ai/check-a-memory-bank.md).

## Before you start
- You're signed in as an install admin.
- For the deeper sign-in check only: sign-in to the Cloudflare account that runs this 10x Wiki.

## Steps
1. Open the account menu (top right) and choose **Admin**.
2. Choose the **Health** tab.
3. Read the summary at the top, such as "1 thing is broken", and the line "Checked *time*. This 10x Wiki runs version *n*."
4. For each line that isn't **Working**, read "What to do" and use the link next to it.
5. To check again after a fix, choose **Check again**.

### The deeper sign-in check (optional)
The checks above can't see how the sign-in app is set up inside Cloudflare. This one compares it with how 10x Wiki needs it.

1. At the bottom of Health, under **Check the sign-in settings in Cloudflare**, choose **Make a read-only token**. Cloudflare's form opens with the permissions already ticked.
2. Under **Token expiration**, choose **7 days**. Press **Review token**, then **Create token**, then **Copy**.
3. Paste it into **Cloudflare token** on the Health page. Paste it only there, never into a chat.
4. Press **Check sign-in settings**.
5. Afterwards, choose **delete the token** and delete it in Cloudflare.

## What you should see
Each line shows **Working**, **Needs attention**, **Broken** or **Not checked**, what was found, and what to do.

| Check | When it's working it says |
|---|---|
| Sign-in settings | "The three sign-in settings are in place, for the Cloudflare team "*name*"." |
| Sign-in provider (Cloudflare Access) | "Cloudflare Access answers for this 10x Wiki's sign-in app." |
| Sign-in session storage (KV) | "KV saved a test value and gave it back." |
| Save ordering (Durable Objects) | "The Durable Object that keeps saves in order answered." |
| Member list | "The member list answers: *n* members, *n* install admin(s)." |
| Storage test save | "Storage saved a test file and gave it back." |
| Last download | "The last download was *when*, by *who*." It's **Needs attention** if nobody has downloaded for 7 days or more. |
| Version | "This is version *n*, the newest." On an install not deployed by the installer, it says it can't look up newer versions; that's **Not checked**, not a problem. On an install Cloudflare builds from GitHub, it says so, and to update with Sync fork. |

The deeper check adds lines for: the token, "Sign-in app in Cloudflare", "Return address after sign-in", "What sign-in asks for", "PKCE", "Client secret required", "Login methods", "Straight to the email code", and the Workers plan.

Login methods are right when only the emailed code is offered, or the emailed code and Google ([Let people sign in with Google](sign-in-with-google.md)). The line says which. The emailed code must stay on: guests need it, and without it a broken Google setup would lock everyone out.

## If it didn't work
Every message, with its cause and fix, is in [Setup, install and health messages](../troubleshooting/setup-install-and-health.md#health-checks). The usual fixes:
- Sign-in lines broken: [Repair sign-in](repair-sign-in.md).
- Last download: [Download everything](../export/download-everything.md).
- Storage or Durable Objects not answering: check [cloudflarestatus.com](https://www.cloudflarestatus.com), then check again later.
