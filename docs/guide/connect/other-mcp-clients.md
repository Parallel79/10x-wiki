# Connect another AI app

**Who this is for:** members who use an AI app other than Claude or ChatGPT, and the people who set those apps up.
**Role needed:** member of this 10x Wiki.

10x Wiki is a remote MCP server (the Model Context Protocol). Any AI app that can add a remote MCP server with OAuth sign-in should work.

> **Not yet verified** for any app other than Claude on the web.

## What the app needs to support
- **Its address allowed.** An install admin chooses which addresses AI apps may send access to. Claude's and ChatGPT's are allowed from the start. See [Allow an AI app](../members/allow-an-ai-app.md).
- **Transport:** Streamable HTTP. The address is `https://<your 10x Wiki>/mcp`. The older SSE transport isn't offered.
- **Sign-in:** OAuth 2.1 with PKCE (S256). The app registers itself in one of two ways:
  - a Client ID Metadata Document (newer apps, including Claude);
  - dynamic client registration (older apps).
- **Scope:** one scope, `wiki`. `offline_access` is allowed too.
- 10x Wiki publishes its sign-in details at the standard addresses: `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server`. A request to `/mcp` without a token is answered 401, with a `WWW-Authenticate` header that points to the first. Most apps find them by themselves from the `/mcp` address.

There are no API keys. Never paste a key or token into an AI app's settings for 10x Wiki; it signs in with your email instead.

## Steps
1. In your AI app, find where you add a remote MCP server or custom connector.
2. Enter the address `https://<your 10x Wiki>/mcp`.
3. Choose OAuth as the sign-in method, if asked.
4. Connect. The page "Connect *address* to your 10x Wiki?" opens.
   - The address in bold is where the app sends your access. Continue only if it's the app you just started connecting from.
   - "This app can't connect to this 10x Wiki" means an install admin hasn't allowed that address. Ask one to [allow it](../members/allow-an-ai-app.md). Desktop and command-line apps, such as Claude Code, need `localhost` allowed.
   - "This sends access to an app on your computer." appears for desktop and command-line apps. Continue only if you just started connecting from it.
5. Press **Continue**, then type your email and the code Cloudflare emails you (or press **Google**, if your company turned it on).
6. Choose what the app may read and change, then press **Connect**. By default it reads every memory bank you can read and changes only your personal one.
   A 10x Wiki page says "Connected to *address*" and takes you back to the app. If it stays there, press **Return to the app**.
7. Ask the app to call the `whoami` tool.

## What you should see
- `whoami` answers "Signed in to 10x Wiki as *your email*." as text, and `{"email": …, "type": "person"}` as structured data. `list_bundles` has a `note` field saying what this install calls bundles.
- The tools listed are `ping`, `whoami`, `list_bundles`, `get_guide`, `search`, `read`, `save`, `changes` and `undo`. See [What to ask your AI](../ai/what-to-ask.md).

## How long a connection lasts
- The app gets a new access token every hour without asking you.
- After **30 days** the connection ends, and you sign in again. See [Reconnect](reconnect.md).
- If an install admin removes you, every connection ends at once.
- You can end it yourself from the web app: account menu → [Connected apps](../web/connected-apps.md).

## If it didn't work
See [Connecting your AI](../troubleshooting/connecting-your-ai.md).
