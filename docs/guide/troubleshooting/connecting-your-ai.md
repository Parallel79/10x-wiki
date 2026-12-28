# Troubleshooting: connecting your AI

Messages you see while connecting an AI app, or that your AI reports from 10x Wiki's tools. AI tools report refusals as "Refused (*code*): *message*".

<a id="consent-not-verified"></a>
### "It calls itself *name*. Any app can choose that name, so it proves nothing."
- **Where:** on "Connect *address* to your 10x Wiki?", in small print above the buttons.
- **Why:** the app registered itself. Its name is what it chose. The address in bold is where your access really goes.
- **Fix:** continue only if you just started connecting from that app, and the address is the one you expect (for example claude.ai or chatgpt.com). If not, press **Cancel**.

<a id="host-not-allowed"></a>
### "This app can't connect to this 10x Wiki"
- **Why:** the app wants to send access to an address no install admin has allowed.
- **Fix:** if you trust it, ask an install admin to [allow its address](../members/allow-an-ai-app.md). If you didn't start connecting an app just now, close the page: someone may be trying to get access to your 10x Wiki.

<a id="consent-loopback"></a>
### "This sends access to an app on your computer."
- **Why:** a desktop or command-line app is connecting.
- **Fix:** continue only if you just started connecting from it.

<a id="link-no-longer-works"></a>
### "Connected to *address*" stays on screen
- **Why:** your browser didn't move on by itself.
- **Fix:** press **Return to the app**. If the app then says it couldn't connect, start connecting again from the app.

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
- **Fix:** connecting again at once uses the same email, because Cloudflare remembers it. First, in the same browser:
  1. Open your 10x Wiki's address. If you're signed in, press **Sign out** in the account menu. If not, press **Continue**, then **Sign in with another email**.
  2. Connect your AI again, with the email you were invited with.

  Or connect in a new private window. If your email is the right one, ask an install admin to invite you.

<a id="not-set-up"></a>
### "Sign-in is not set up for this install."
- **Fix:** an install admin follows [Set up sign-in](../install/set-up-sign-in.md).

<a id="connection-not-given"></a>
### "Refused (no_access): … or this connection wasn't given it." / "Refused (read_only): This connection can read this memory bank but not change it." / Your AI says it's only a viewer where you're a contributor or admin
- **Why:** you chose what this AI app may reach when you connected it, and this memory bank wasn't one it may read, or change. A memory bank made after you connected, or one you got a role on since, isn't one it may change until you allow it, even if you're its admin.
- **What your AI sees:** its list of memory banks shows "viewer through this connection (own role: admin)" there. A higher role won't help, so don't ask an admin for one.
- **Fix:** open the link your AI gives you, which ends in `/allow?bundle=…`, and press **Allow**. Or, under [Connected apps](../web/connected-apps.md#change-what-it-may-reach), press **Change** next to the app and tick it under **It may change**. Its next try works; you don't need to reconnect.

<a id="sign-in-ended"></a>
### "Refused (not_signed_in): This sign-in has ended. Sign in again."
- **Why:** you, or an install admin, signed you out everywhere, or you were removed and invited again. Also once for everyone after the December 2026 security update.
- **Fix:** [reconnect](../connect/reconnect.md).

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
