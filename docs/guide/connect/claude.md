# Connect Claude

**Who this is for:** any member who uses Claude on the web, on the desktop app, or on a phone.
**Role needed:** member of this 10x Wiki. What Claude can then do depends on your memory bank roles.

| Where | Status |
|---|---|
| Claude on the web (claude.ai) | Verified on 4 December 2026 (D27) |
| Claude desktop app | **Not yet verified** |
| Claude on a phone | **Not yet verified** |

Claude's menus change from time to time. If a label below doesn't match, look for **Plugins** or "Connectors" in Claude, or see Claude's help on custom connectors.

## Before you start
- Your 10x Wiki's AI address. It's at the bottom of every page in the web app: "Connect your AI app to `https://…/mcp`." It always ends in `/mcp`.
- The work email you were invited with. Cloudflare emails a one-time code to it, unless you sign in with Google.
- A Claude plan that allows custom connectors. On Claude for Work (Team or Enterprise), an owner may need to add the connector for the organisation first.

## Steps: Claude on the web
1. Open [claude.ai](https://claude.ai) and sign in to Claude.
2. In the left sidebar, choose **Plugins**. (Older Claude menus called this **Settings** → **Connectors**; that address now opens **Plugins** → **Your plugins**.)
3. Press **Add** (top right of the list), then choose **Add custom connector**.
4. Paste your 10x Wiki's AI address, ending in `/mcp`, into **Server URL**.
5. Press **Continue**.
6. A 10x Wiki page opens: "Connect **claude.ai** to your 10x Wiki?" If it doesn't, find the new connector in **Your plugins** and choose **Connect** in its menu.
7. Check the address in bold is **claude.ai** or **claude.com**. The name the app gives itself doesn't count: any app can call itself Claude. Then press **Continue**.
8. On Cloudflare's page, type your work email and press the button to get a code.
9. Open the email from Cloudflare, copy the code, and type it on Cloudflare's page. If your company turned Google on, you can press **Google** instead of typing your email and the code.
10. A 10x Wiki page asks "What may **claude.ai** reach?"
   - Under **It may read**, **Every memory bank you can read** is chosen. To limit it, choose **Only these** and tick the ones it may read.
     If your 10x Wiki has a skills bank, it's last in that list, marked "the company's skills: read only". Tick it if the app should use the company's skills. It's never under **It may change**: your AI only reads skills.
   - Under **It may change**, only your personal memory bank is ticked. Tick any other it may save to. It can change only memory banks where you're a contributor or admin.
   - Press **Connect**. You can change this later, without reconnecting: see [Connected apps](../web/connected-apps.md#change-what-it-may-reach).
11. You return to Claude. The connector is listed under **Your plugins** as a **Custom connector**, with your 10x Wiki's address under its name.
12. In a new chat, ask: "Using 10x Wiki, who am I signed in as?"

**Checked on 7 December 2026:** steps 1 to 5 match Claude's current menus, and a connector added this way works. Steps 6 to 11 were last walked on 4 December 2026, in Claude's older menus, before 10x Wiki asked what an app may reach (step 10).

## Steps: Claude desktop app and phone
**Not yet verified.**
1. Connectors you add on claude.ai should also appear in the Claude desktop and phone apps when you're signed in to the same Claude account.
2. If the desktop app asks you to connect, follow steps 6 to 11 above.
3. To add the connector from the desktop app instead, look for **Add custom connector** in its settings, as on the web.

## What you should see
- Claude tells you the email you're signed in with (the `whoami` tool).
- Asking "What memory banks can I see in 10x Wiki?" lists them, with your role in each. A memory bank Claude may only read shows as viewer, whatever your own role, and Claude gives you a link to allow it.
- In the web app, the account menu → **Connected apps** lists Claude, with what it may reach. See [Connected apps](../web/connected-apps.md).
- In the web app, nothing changes. Connecting an AI doesn't sign you in or out there.

## If it didn't work
- "*email* isn't a member of this 10x Wiki": you used a different email than the one invited. Ask an install admin, or sign in with your work email.
- "Sign-in is not set up for this install.": an install admin needs to [set up sign-in](../install/set-up-sign-in.md).
- "This sign-in link no longer works": start connecting again from Claude.
- Claude doesn't show the new tools after an update: [Reconnect](reconnect.md).
- More: [Connecting your AI](../troubleshooting/connecting-your-ai.md).

## Next
- [What to ask your AI](../ai/what-to-ask.md)
