# Connect Claude

**Who this is for:** any member who uses Claude on the web, on the desktop app, or on a phone.
**Role needed:** member of this 10x Wiki. What Claude can then do depends on your memory bank roles.

| Where | Status |
|---|---|
| Claude on the web (claude.ai) | Verified on 4 December 2026 (D27) |
| Claude desktop app | **Not yet verified** |
| Claude on a phone | **Not yet verified** |

Claude's menus change from time to time. If a label below doesn't match, look for "Connectors" in Claude's settings, or see Claude's help on custom connectors.

## Before you start
- Your 10x Wiki's AI address. It's at the bottom of every page in the web app: "Connect your AI app to `https://…/mcp`." It always ends in `/mcp`.
- The work email you were invited with. Cloudflare emails a one-time code to it.
- A Claude plan that allows custom connectors. On Claude for Work (Team or Enterprise), an owner may need to add the connector for the organisation first.

## Steps: Claude on the web
1. Open [claude.ai](https://claude.ai) and sign in to Claude.
2. Open **Settings**, then **Connectors**.
3. Choose **Add custom connector**.
4. Name it, for example `10x Wiki`.
5. Paste your 10x Wiki's AI address, ending in `/mcp`, into the server address field.
6. Choose **Add**.
7. Choose **Connect** next to the new connector. A 10x Wiki page opens: "Connect Claude to your 10x Wiki?"
8. Check the page says "Published by **claude.ai**" (or another Anthropic address). Then press **Continue**.
9. On Cloudflare's page, type your work email and press the button to get a code.
10. Open the email from Cloudflare, copy the code, and type it on Cloudflare's page.
11. You return to Claude. The connector shows as connected.
12. In a new chat, ask: "Using 10x Wiki, who am I signed in as?"

## Steps: Claude desktop app and phone
**Not yet verified.**
1. Connectors you add on claude.ai should also appear in the Claude desktop and phone apps when you're signed in to the same Claude account.
2. If the desktop app asks you to connect, follow steps 7 to 11 above.
3. To add the connector from the desktop app instead, use its **Settings** → **Connectors** → **Add custom connector**, as on the web.

## What you should see
- Claude answers: "Signed in to 10x Wiki as *your email*."
- Asking "What memory banks can I see in 10x Wiki?" lists them, with your role in each.
- In the web app, nothing changes. Connecting an AI doesn't sign you in or out there.

## If it didn't work
- "*email* isn't a member of this 10x Wiki": you used a different email than the one invited. Ask an install admin, or sign in with your work email.
- "Sign-in is not set up for this install.": an install admin needs to [set up sign-in](../install/set-up-sign-in.md).
- "This sign-in link no longer works": start connecting again from Claude.
- Claude doesn't show the new tools after an update: [Reconnect](reconnect.md).
- More: [Connecting your AI](../troubleshooting/connecting-your-ai.md).

## Next
- [What to ask your AI](../ai/what-to-ask.md)
