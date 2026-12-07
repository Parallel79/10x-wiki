# Troubleshooting: connecting your AI

Messages you see while connecting an AI app, or that your AI reports from 10x Wiki's tools. AI tools report refusals as "Refused (*code*): *message*".

<a id="consent-not-verified"></a>
### "This app registered itself; its name is not verified."
- **Where:** on "Connect *app* to your 10x Wiki?".
- **Why:** the app registered itself without a verified publisher. That's normal for some apps, including ChatGPT.
- **Fix:** continue only if you just started connecting from that app. If you didn't, press **Cancel**.

<a id="consent-loopback"></a>
### "This sends access to an app on your computer."
- **Why:** a desktop or command-line app is connecting.
- **Fix:** continue only if you just started connecting from it.

<a id="link-no-longer-works"></a>
### "This sign-in link no longer works"
- **Fix:** start connecting again from your AI app ("Start connecting again from your app.").

<a id="app-not-verified"></a>
### "This app could not be verified"
- **Why:** 10x Wiki couldn't read the app's published details.
- **Fix:** try again later.

### "Sign-in failed"
- **Why:** Cloudflare's sign-in didn't complete. The reason follows.
- **Fix:** connect again. If it keeps failing, an install admin should open [Check health](../install/check-health.md).

<a id="not-a-member"></a>
### "Not a member" / "*email* is not a member of this 10x Wiki."
- **Why:** you signed in with an email that isn't on the member list.
- **Fix:** connect again with the email you were invited with, or ask an install admin to invite you.

<a id="not-set-up"></a>
### "Sign-in is not set up for this install."
- **Fix:** an install admin follows [Set up sign-in](../install/set-up-sign-in.md).

<a id="not-signed-in"></a>
### "Refused (not_signed_in): Sign in again."
- **Why:** your connection ended. Connections last 30 days, and end at once if you're removed.
- **Fix:** [Reconnect](../connect/reconnect.md).

### "Refused (not_signed_in): This token is the web app's. Connect your AI app to sign in."
- **Why:** the app tried to use a web app session. AI apps must connect on their own.
- **Fix:** add 10x Wiki as a connector in the AI app ([Connect another AI app](../connect/other-mcp-clients.md)).

### The AI says it has no 10x Wiki tools, or old tools
- **Why:** the connector isn't turned on for this chat, the chat started before you connected, or 10x Wiki was updated since.
- **Fix:** start a new chat with the connector on. After an update, [reconnect](../connect/reconnect.md).

### "Refused (unknown_topic): No guide called "*topic*". Topics: conventions, sync, query, save, meeting."
- **Why:** the AI asked for a procedure that doesn't exist.
- **Fix:** nothing for you to do; the AI should use one of the topics listed.
