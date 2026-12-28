# Set up sign-in

**Who this is for:** the person finishing an install that was deployed without the installer page ([from GitHub](install-from-github.md), by Parallel79, or with `wrangler`).
**Role needed:** owner or admin of the Cloudflare account that runs this 10x Wiki. No 10x Wiki role is needed: nobody can sign in yet.

This sets up the emailed-code sign-in in your Cloudflare account and makes you the first install admin. It takes about five minutes.

## Before you start
- Your 10x Wiki's address.
- Sign-in to the Cloudflare account that runs it.
- A payment card, if you haven't turned on Workers Paid and Zero Trust yet.

## Steps
1. Open your 10x Wiki's address. You see **Sign-in is not set up yet**.
2. Choose **Set up sign-in**. The page `/setup` opens: "Set up sign-in".
3. **Have the Workers Paid plan.** Choose **Open Workers plans in Cloudflare**. If it says Workers Paid under your current plan, you already have it. If not, upgrade.
4. **Turn on Cloudflare Zero Trust (free).** Choose **Open Zero Trust in Cloudflare**, choose a team name (anything, such as your company's name), then choose the Free plan. Cloudflare asks for a payment card even for the Free plan; it isn't charged.
5. **Make a setup token in Cloudflare.** Choose **Make the token in Cloudflare**. Cloudflare's form opens, named "10x Wiki setup (delete after use)", with everything already ticked.
6. Choose your account if Cloudflare asks.
7. Under **Token expiration**, choose **7 days**.
8. Press **Review token**, then **Create token**.
9. Press **Copy** next to the token.
10. Back on the setup page, paste the token into **Cloudflare token**. Paste it only there, never into a chat.
11. In **Your email address**, type the email you'll sign in with. "You'll sign in with it, as this 10x Wiki's first admin."
12. Press **Set up sign-in**.
13. Under "Two things to do now", choose **Open API tokens in Cloudflare**, find **10x Wiki setup**, and choose **Delete**.
14. Press **Sign in**, and sign in with the email you typed.

## What you should see
- A green banner, **Sign-in is set up**, listing what was made: "The sign-in policy is ready", "The 10x Wiki sign-in app is made", "The settings are stored in the Worker".
- Sign-in works with your email and the code Cloudflare emails you. "The new settings can take up to a minute to arrive": if sign-in says it isn't set up yet, wait a moment and try again.
- After signing in, you see **Admin** in the account menu.
- Opening `/setup` again now says **Sign-in is set up**. From then on it only offers [Repair sign-in](repair-sign-in.md).

The token is used for this setup only. It is never stored.

## If it didn't work
- "Zero Trust isn't turned on in this Cloudflare account yet." Do step 4, then paste the token again.
- "This Cloudflare account seems to be on the Workers Free plan." Do step 3. If you're sure you already have Workers Paid, tick **I have Workers Paid: carry on anyway** and press the button again. **Not yet verified:** the plan check is a best guess (D64).
- "That token can't see this 10x Wiki in Cloudflare." Make the token in the account that runs this 10x Wiki.
- More: [Setup, install and health messages](../troubleshooting/setup-install-and-health.md).

## Next
- [Invite your first members](invite-your-first-members.md)
- [Check health](check-health.md)
- Optional: [Let people sign in with Google](sign-in-with-google.md), if your company uses Google Workspace.
- Optional: [Brand Cloudflare's sign-in page](brand-the-sign-in-page.md) with your company's name and logo.
