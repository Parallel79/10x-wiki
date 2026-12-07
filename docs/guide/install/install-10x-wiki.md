# Install 10x Wiki

**Who this is for:** the person who installs 10x Wiki for their company. You become its first install admin.
**Role needed:** owner or admin of the company's Cloudflare account.

> **Not available yet.** The installer page described below is built, but Parallel79 hasn't put it online yet (decision D62). Until it is, 10x Wiki is deployed in one of two ways:
> - Parallel79 deploys it into your Cloudflare account with you. Then you finish with [Set up sign-in](set-up-sign-in.md).
> - A technical person deploys it with Cloudflare's `wrangler` tool, following `docs/INSTALL-NOTES.md` in the 10x Wiki repository (the repository is private: ask Parallel79 for access). Then you finish with [Set up sign-in](set-up-sign-in.md).
>
> **Also not available yet:** installing with a coding agent (such as Claude Code) that runs `npx 10x-wiki install` on your computer. It's built, but the package isn't published yet (D77). See [Install 10x Wiki with your agent](../install-with-your-agent.md).
>
> **Not yet verified:** no full install has been timed yet. The goal is under 20 minutes.

## Before you start
- A Cloudflare account, and an email address you can open now.
- A payment card. See [What it costs](../start-here/what-it-costs.md).
- The installer page's address, from Parallel79.

## Steps
The installer page shows every step on one page, numbered.

1. Open the installer page.
2. **Cloudflare account.** If you don't have one, choose the sign-up link and confirm your email from the message Cloudflare sends.
3. **Workers Paid.** Choose **Open Workers plans in Cloudflare**. If your current plan already says **Workers Paid**, go on. If not, choose Workers Paid and pay.
4. **Zero Trust.** Choose **Open Zero Trust in Cloudflare**.
   1. Type a team name. Anything works, such as your company's name; people see it in the sign-in address.
   2. Choose the **Free** plan.
   3. Enter a payment card. The Free plan isn't charged.
   4. Finish Cloudflare's questions, then come back to the installer page.
5. **Token.** Choose **Make the token in Cloudflare**. Cloudflare opens its "Create token" form, named **10x Wiki install (delete after use)**, with the permissions already ticked. Don't change them.
6. Under **Token expiration**, choose **7 days**.
7. Press **Review token**, then **Create token**.
8. Press **Copy** next to the token. Cloudflare shows it only once.
9. Back on the installer page, paste the token into **Cloudflare token**. Type it nowhere else, and never paste it into a chat.
10. In **Your email address**, type the email you'll sign in with. You'll be the first admin.
11. Leave **Name** as `10x-wiki`, unless you want another. It becomes the first part of your address: `name.your-account.workers.dev`.
12. Press **Install 10x Wiki**, and keep the page open for about a minute.
13. When it's done, choose **Open API tokens in Cloudflare**, find **10x Wiki install**, and delete it.
14. Choose your 10x Wiki's link and sign in ([Sign in and out](../web/sign-in-and-out.md)).

## What you should see
- The installer lists each step as it finishes, with how long it took:
  - "The account has what 10x Wiki needs";
  - "It has its workers.dev address";
  - "Storage for sign-in sessions is ready";
  - "The app's look (stylesheet, fonts, icons) is uploaded";
  - "The sign-in policy is ready";
  - "The 10x Wiki sign-in app is made";
  - "The settings are stored in the Worker".
- Your 10x Wiki opens at `https://name.your-account.workers.dev`. A brand-new address can take a minute or two to start working.
- After you sign in, you see "Your memory banks", with your own personal memory bank, and **Admin** in the account menu.

## If it didn't work
- "Zero Trust isn't turned on…", "…on the Workers Free plan", "Cloudflare didn't accept the token", "The token can't do this…": see [Setup, install and health messages](../troubleshooting/setup-install-and-health.md).
- If the token can see more than one Cloudflare account, the installer asks which one. Choose it and paste the token again.
- If the page is closed part-way, open the installer again and paste the token. Steps already done are picked up where they stopped.

## Next
- [Invite your first members](invite-your-first-members.md)
- [Download everything](../export/download-everything.md), once there's something in it
