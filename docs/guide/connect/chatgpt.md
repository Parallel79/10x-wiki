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
7. Save it, then choose to connect. A 10x Wiki page opens: "Connect **chatgpt.com** to your 10x Wiki?"
   - Check the address in bold is **chatgpt.com**. The name the app gives itself doesn't count: any app can call itself ChatGPT.
8. Press **Continue**.
9. On Cloudflare's page, type your work email, then the code Cloudflare emails you (or press **Google**, if your company turned it on).
10. A 10x Wiki page asks "What may **chatgpt.com** reach?"
   - Under **It may read**, **Every memory bank you can read** is chosen. To limit it, choose **Only these** and tick the ones it may read.
     If your 10x Wiki has a skills bank, it's last in that list, marked "the company's skills: read only". Tick it if the app should use the company's skills. It's never under **It may change**: your AI only reads skills.
   - Under **It may change**, only your personal memory bank is ticked. Tick any other it may save to. It can change only memory banks where you're a contributor or admin.
   - Press **Connect**.
11. You return to ChatGPT. In a chat, enable the 10x Wiki connector and ask: "Using 10x Wiki, who am I signed in as?"

## What you should see
- ChatGPT answers with the email you're signed in with.

## If it didn't work
- See [Connecting your AI](../troubleshooting/connecting-your-ai.md).
- If ChatGPT has no way to add a custom connector on your plan, 10x Wiki can't be used from ChatGPT on that plan.
