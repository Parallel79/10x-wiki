# Connect ChatGPT

**Who this is for:** any member who uses ChatGPT.
**Role needed:** member of this 10x Wiki.

> **Not yet verified.** 10x Wiki supports the way ChatGPT registers itself, but nobody has connected ChatGPT to a live install yet. ChatGPT's menus change often, and custom connectors may need **Developer mode** and a particular ChatGPT plan. If a label below doesn't match, see OpenAI's help on connectors or developer mode.

## Before you start
- Your 10x Wiki's AI address, ending in `/mcp`. It's at the bottom of every page in the web app.
- The work email you were invited with.

## Steps
1. In ChatGPT, open **Settings**, then **Apps & Connectors**.
2. Open **Advanced settings** and turn on **Developer mode**, if your plan shows it.
3. Back in **Apps & Connectors**, choose **Create**.
4. Name it `10x Wiki`.
5. Paste your 10x Wiki's AI address, ending in `/mcp`.
6. For authentication, choose **OAuth**.
7. Save it, then choose to connect. A 10x Wiki page opens: "Connect ChatGPT to your 10x Wiki?"
   - It may say "This app registered itself; its name is not verified." That's normal for ChatGPT. Continue only if you just started connecting from ChatGPT.
8. Press **Continue**.
9. On Cloudflare's page, type your work email, then the code Cloudflare emails you.
10. You return to ChatGPT. In a chat, enable the 10x Wiki connector and ask: "Using 10x Wiki, who am I signed in as?"

## What you should see
- ChatGPT answers with your email: "Signed in to 10x Wiki as *your email*."

## If it didn't work
- See [Connecting your AI](../troubleshooting/connecting-your-ai.md).
- If ChatGPT has no way to add a custom connector on your plan, 10x Wiki can't be used from ChatGPT on that plan.
