# Repair sign-in

**Who this is for:** an install admin, when sign-in has stopped working or Health says to repair it.
**Role needed:** owner or admin of the Cloudflare account that runs this 10x Wiki. You don't need to be signed in to 10x Wiki: this works even when nobody can sign in.

Repair "makes the sign-in app in Cloudflare again, exactly as 10x Wiki needs it, and stores its new settings. Members, roles and memory banks stay as they are. People who are signed in stay signed in."

## Before you start
- Look at **Admin → Health** first, if you can still sign in. It may name a different problem. See [Check health](check-health.md).
- Sign-in to the Cloudflare account that runs this 10x Wiki.

## Steps
1. Open `https://<your 10x Wiki>/setup?repair=1`. Or open `/setup` and choose **Repair sign-in**. The page "Repair sign-in" opens.
2. Choose **Make the token in Cloudflare**. Choose your account if Cloudflare asks.
3. Under **Token expiration**, choose **7 days**. Press **Review token**, then **Create token**.
4. Press **Copy** next to the token.
5. Paste it into **Cloudflare token** on the Repair page. Paste it only there, never into a chat.
6. Press **Repair sign-in**.
7. Delete the token in Cloudflare (**Open API tokens in Cloudflare** → **10x Wiki setup** → **Delete**).
8. Sign out, then sign in again to prove it works.

## What you should see
- The banner **Sign-in is set up**, listing what was made and how people sign in now: "People sign in with the emailed code (One-time PIN).", or "… or Google."
- **Admin → Health** shows the sign-in lines as Working. The deeper check (with a read-only token) shows every sign-in setting as Working.
- Every member keeps their roles. Nobody was signed out.

**Google stays on** if it was on ([Let people sign in with Google](sign-in-with-google.md)). Any other login method is taken off, and the result names it. If there was no old sign-in app to read, or it accepted every login method, the result says Google has to be turned on again.

Repair replaces only 10x Wiki's own sign-in app in Cloudflare. It never changes who the install admins are.

## If it didn't work
- It stopped part-way. Run it again: a repair that fails doesn't lose the Google setting.
- "That token can't see this 10x Wiki in Cloudflare." Make the token in the account that runs this 10x Wiki.
- More: [Setup, install and health messages](../troubleshooting/setup-install-and-health.md).
