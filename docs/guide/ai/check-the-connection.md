# Check the connection

**Who this is for:** anyone who just connected an AI app, or whose AI says it can't reach 10x Wiki.
**Role needed:** member.

## Before you start
- Your AI app has the 10x Wiki connector added and connected ([Connect Claude](../connect/claude.md)).

## Steps
1. Start a new chat. Turn on the 10x Wiki connector for it, if your app asks.
2. Ask: **"Using 10x Wiki, who am I signed in as?"** Your AI uses the `whoami` tool.
3. Ask: **"Ping 10x Wiki."** Your AI uses the `ping` tool.

## What you should see
- `whoami`: the email you're signed in with. (Its full text answer is "Signed in to 10x Wiki as *your email*.", followed by what your people call memory banks; some apps, Claude among them, show the AI only the email.)
- `ping`: that 10x Wiki answered, and its version, such as 0.1.0.

## If it didn't work
- The AI says it has no 10x Wiki tools: the connector isn't turned on for this chat, or the chat started before you connected. Start a new chat.
- "Refused (not_signed_in): Sign in again.": [Reconnect](../connect/reconnect.md).
- "*email* is not a member of this 10x Wiki.": you connected with another email, or you were removed. See [Connecting your AI](../troubleshooting/connecting-your-ai.md).
