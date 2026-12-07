# Connect another AI app

**Who this is for:** members who use an AI app other than Claude or ChatGPT, and the people who set those apps up.
**Role needed:** member of this 10x Wiki.

10x Wiki is a remote MCP server (the Model Context Protocol). Any AI app that can add a remote MCP server with OAuth sign-in should work.

> **Not yet verified** for any app other than Claude on the web.

## What the app needs to support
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
4. Connect. The page "Connect *app* to your 10x Wiki?" opens.
   - "Published by *domain*" means the app's name is verified.
   - "This app registered itself; its name is not verified." means it isn't. Continue only if you just started connecting from that app.
   - "This sends access to an app on your computer." appears for desktop and command-line apps. Continue only if you just started connecting from it.
5. Press **Continue**, then type your email and the code Cloudflare emails you.
6. Ask the app to call the `whoami` tool.

## What you should see
- `whoami` answers "Signed in to 10x Wiki as *your email*." as text, and `{"email": …, "type": "person", "note": …}` as structured data. `note` says what this install calls bundles; `list_bundles` has it too.
- The tools listed are `ping`, `whoami`, `list_bundles`, `get_guide`, `search`, `read`, `save`, `changes` and `undo`. See [What to ask your AI](../ai/what-to-ask.md).

## How long a connection lasts
- The app gets a new access token every hour without asking you.
- After **30 days** the connection ends, and you sign in again with a code. See [Reconnect](reconnect.md).
- If an install admin removes you, every connection ends at once.

## If it didn't work
See [Connecting your AI](../troubleshooting/connecting-your-ai.md).
