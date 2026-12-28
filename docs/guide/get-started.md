# Get started

**Who this is for:** everyone new to 10x Wiki. The person installing it does all three steps. If an install admin invited you, start at [step 2](#step-2-sign-in-on-the-web).

At the end you'll have your company's 10x Wiki running in your own Cloudflare account, you'll be signed in to its web app, and your AI app (Claude, ChatGPT or another) will read your memory banks and save to them, after your yes.

| You are… | Your steps | Time |
|---|---|---|
| Installing 10x Wiki for your company | [1](#step-1-install-and-set-up), [2](#step-2-sign-in-on-the-web) and [3](#step-3-connect-your-ai-app) | About 30 minutes |
| Invited by an install admin | [2](#step-2-sign-in-on-the-web) and [3](#step-3-connect-your-ai-app) | About 5 minutes |

New to the words? [Concepts](concepts.md) explains install, memory bank, page, source and role in a few minutes.

## Step 1: Install and set up
**For:** the person who installs it. You become its first **install admin**.

You need:
- a Cloudflare account, on **Workers Paid** (from US$5 a month), and a payment card to turn on Zero Trust's Free plan, which isn't charged ([What it costs](start-here/what-it-costs.md));
- a GitHub account;
- an email address you can open now: Cloudflare sends a sign-in code to it.

No programming, and nothing to install on your computer. More in [Before you begin](start-here/before-you-begin.md).

Choose your names first. The install's name and memory bank names can't be changed later: [Naming your wiki](start-here/naming-your-wiki.md).

1. **Make your copy and deploy it.** On GitHub, fork `Parallel79/10x-wiki` with only the `stable` branch. In Cloudflare, go to **Workers & Pages** → **Create** → **Import a repository**, and choose your fork. Keep the build command `npm run build`, turn **preview builds off**, and leave **Cloudflare Access off**. Press **Deploy**. Full steps: [Install from GitHub](install/install-from-github.md).
2. **Set up sign-in.** Open your new address. It says **Sign-in is not set up yet**. Choose **Set up sign-in** and follow the page: check Workers Paid, turn on Zero Trust (free), make a setup token in Cloudflare, paste it, and type your email. Then delete the token, as the page says. Full steps: [Set up sign-in](install/set-up-sign-in.md).
3. **Create memory banks and invite people.** Sign in. In the account menu, open **Admin**: create a memory bank for each subject or team under **Memory banks**, and invite people under **People**. 10x Wiki sends no email: copy each person's sign-in link and send it yourself. Make a second install admin, so you're never the only one. Full steps: [Invite your first members](install/invite-your-first-members.md).

**Done when:** you see **Admin** in the account menu, and **Admin** → **Health** shows Working for everything except "Last download".

## Step 2: Sign in on the web
**For:** everyone, including the install admin.

You need the sign-in link an install admin sent you (or your 10x Wiki's address), and the work email you were invited with.

1. Open the link. Press **Continue**.
2. On Cloudflare's page, type your work email, then the one-time code Cloudflare emails you. Or press **Google**, if your company turned it on.
3. You see **Your memory banks**, each with your role: Viewer reads, Contributor also saves, Admin also manages members.
4. Look at the bottom of the page: "Connect your AI app to `https://…/mcp`." That's your 10x Wiki's **AI address**. You need it in step 3.

A sign-in lasts 30 days in that browser. Full steps: [Sign in and out](web/sign-in-and-out.md). What's on the screen: [Find your way around](web/find-your-way-around.md).

**Done when:** you see **Your memory banks**.

## Step 3: Connect your AI app
**For:** everyone who uses an AI app.

10x Wiki is an **MCP server** (Model Context Protocol), the standard way AI apps connect to tools. Your AI app connects to your AI address, the one ending in `/mcp`, and you sign in with your work email, as on the web. There are no API keys: never paste a key or token into your AI app for 10x Wiki.

| Your AI app | How to connect | Status |
|---|---|---|
| Claude on the web (claude.ai) | [Connect Claude](connect/claude.md) | Verified |
| Claude desktop app or phone | [Connect Claude](connect/claude.md#steps-claude-desktop-app-and-phone) | **Not yet verified** |
| ChatGPT | [Connect ChatGPT](connect/chatgpt.md) | **Not yet verified** |
| Another MCP app, such as Claude Code | [Connect another AI app](connect/other-mcp-clients.md). An install admin may need to [allow it](members/allow-an-ai-app.md) first. | **Not yet verified** |

In every app it goes the same way:
1. Add a **custom connector** (or remote MCP server) with your AI address, ending in `/mcp`.
2. A 10x Wiki page asks "Connect *address* to your 10x Wiki?" Check the address in bold is the app you started from, such as **claude.ai**, then press **Continue**.
3. Type your work email, then the code Cloudflare emails you (or press **Google**, if your company turned it on).
4. Choose what the app may reach. By default it reads every memory bank you can read, and changes only your personal memory bank. Tick any other memory bank it may save to, then press **Connect**. You can change this later in [Connected apps](web/connected-apps.md), without reconnecting.

**Done when:** in a new chat, you ask "Using 10x Wiki, who am I signed in as?" and your AI answers with your email. If it doesn't, see [Check the connection](ai/check-the-connection.md).

## Your first questions
Mention **10x Wiki** the first time, so your AI knows to use it:
- "Which 10x Wiki memory banks can I use, and what's my role?"
- "Catch me up on my 10x Wiki memory banks."
- "What did we decide about pricing? Check the Leadership memory bank."
- "Save what we just agreed to my memory bank." Your AI shows you what it will save and waits for your yes.

Every prompt, and what each needs: [What to ask your AI](ai/what-to-ask.md).

## Before you rely on it
- **Nobody backs it up for you.** Once there's content, an install admin should [download everything](export/download-everything.md) every week and keep the copy outside Cloudflare.
- Every change is recorded with who made it, and can be undone: [See history](web/see-history.md), [Undo with your AI](ai/undo-with-your-ai.md).
- Planned but not built yet: [Coming later](coming-later.md).

## If it didn't work
- Signing in: [Signing in](troubleshooting/signing-in.md)
- Installing and setting up: [Setup, install and health](troubleshooting/setup-install-and-health.md)
- Connecting your AI: [Connecting your AI](troubleshooting/connecting-your-ai.md)
- Any other message: [Troubleshooting](troubleshooting/index.md)
