# Update 10x Wiki

**Who this is for:** install admins, when a newer version is out.
**Role needed:** install admin, and owner or admin of the Cloudflare account that runs this 10x Wiki.

<a id="stay-current"></a>
## Why update
**Security fixes go to the newest release only.** A fix ships in the next release, and older releases don't get one. Updating is how your install gets it. The [releases page](https://github.com/Parallel79/10x-wiki/releases) lists each release, and the `stable` branch always holds the newest. See `SECURITY.md` in the repository.

Before a big update, [download everything](../export/download-everything.md).

## If Cloudflare builds it from GitHub
For an install made with [Install from GitHub](install-from-github.md). **Admin → Health → Version** says: "Cloudflare builds it from your copy of the 10x Wiki repository on GitHub."

1. On GitHub, open your fork. When a new version is out, it says the branch is behind `Parallel79/10x-wiki:stable`.
2. Press **Sync fork**, then **Update branch**.
3. Wait a minute or two. Cloudflare builds and deploys it by itself. You can follow it in the Worker's **Deployments** tab.

**What you should see:** the footer of every page shows the new version. Your memory banks, members, roles and settings are unchanged, and nobody was signed out.

> **Not yet verified:** no Sync fork update has been run live yet (manual check 12.5). Health can't yet tell you a newer version is out; GitHub's "behind" message does.

## If the installer made it

> **Not one click yet.** Each update needs a Cloudflare token that you make and paste (decision D67).
> **Only for installs made by the installer page**, which isn't online yet ([Install 10x Wiki](install-10x-wiki.md)). An install deployed with `wrangler` from a computer is updated the same way it was deployed: Health says "Update it the way it was deployed (wrangler deploy from the repository)."
> **Not yet verified:** no update has been run live yet.

## Before you start
- You see the notice "Version *n* of 10x Wiki is out" at the top of the home page or an admin page. Only install admins see it. Health's **Version** line says the same.
- Sign-in to the Cloudflare account that runs this 10x Wiki.

## Steps
1. In the notice, choose **Update to *n***. The installer's "Update 10x Wiki" page opens, with **Your 10x Wiki's address** filled in.
2. Choose **Make the token in Cloudflare**. Choose your account if Cloudflare asks.
3. Under **Token expiration**, choose **7 days**. Press **Review token**, then **Create token**, then **Copy**.
4. Paste the token into **Cloudflare token**. Paste it only there, never into a chat.
5. Press **Update to *n***, and keep the page open for about a minute.
6. Choose **Open API tokens in Cloudflare**, find **10x Wiki install**, and choose **Delete**.
7. Choose **Back to your 10x Wiki**.

## What you should see
- "10x Wiki is updated to *n*. Nothing else changed. It can take up to a minute for every page to show the new version."
- The footer of every page shows the new version, and **Admin → Health → Version** says it's the newest.
- Your memory banks, members, roles and settings are unchanged. Nobody was signed out.
- AI apps that were already connected keep their old list of tools until they reconnect. See [Reconnect](../connect/reconnect.md).

If the notice says "Ask whoever installed this 10x Wiki to update it.", this install wasn't deployed by the installer. Ask the person or company who deployed it.

## If it didn't work
- "Cloudflare didn't accept the token…" or "The token can't do this…": make the token again from the link, in the account that runs this 10x Wiki.
- "That address isn't a 10x Wiki, so nothing was changed.": check the address. It ends in `workers.dev`.
- More: [Setup, install and health messages](../troubleshooting/setup-install-and-health.md).
