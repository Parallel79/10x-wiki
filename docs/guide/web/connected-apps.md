# Connected apps

**Who this is for:** any member who wants to see what's signed in as them, change what an AI app may reach, or end a connection.
**Role needed:** member of this 10x Wiki. Install admins can see and disconnect anyone's connections, but not change what they may reach.

Every AI app you connect, every Obsidian device you sign in, and every browser you sign in to the web app with, is a connection. Each AI app can do only what you chose for it. You choose when you connect it, and you can change it here at any time.

## See your connections
1. Open the account menu (your initial, top right) → **Connected apps**.
2. **AI apps** lists each one, newest first:
   - the address it sends access to, in bold, and the name it calls itself;
   - when it connected and when the connection ends;
   - what it may read and change, by memory bank name.
3. **Obsidian** lists each device signed in with the 10x Wiki Sync plugin. See [Sync Obsidian](../connect/obsidian.md).
4. **Signed in to the web app** lists each browser signed in as you.

If you don't recognise an AI app, disconnect it.

![Connected apps: an AI app with Change and Disconnect, the Obsidian section, and the browsers signed in to the web app](../images/connected-apps-desktop.png)

## Change what it may reach
Press **Change** next to an AI app or Obsidian device to choose which memory banks it may read and change. It applies from the app's next request: you don't reconnect. See [Change what an app may reach](change-what-an-app-may-reach.md).

When your AI is refused on a memory bank you can change, it may give you a link to a page that asks "Let it change this?". See [Let an app change a memory bank](allow-an-app.md).

## Disconnect one
1. Press **Disconnect** next to it (**Sign out** for a browser).
2. It can't reach anything from its next request. Your other connections keep working.

To sign out of the browser you're using, press **Sign out** in the account menu instead: that signs it out of Cloudflare too.

## Sign out everywhere
1. Under **Sign out everywhere**, press **Sign out everywhere**.
2. Every AI app and every browser signed in as you ends at once, this one included. This browser is signed out of Cloudflare too, as with [Sign out](sign-in-and-out.md), and you see **You're signed out**.
3. Reconnect each AI app you still want. See [Reconnect](../connect/reconnect.md).

Use this if you lost a phone or laptop, or think someone else got access.

## For install admins: someone else's connections
1. Open the account menu → **Admin** → **People**.
2. Press **Apps** next to the person.
3. You see their connections, and can disconnect one or sign them out everywhere. They stay a member.

Only the person can change what their apps may reach. There's no **Change** button here.

To take away everything, [remove them](../members/remove-someone-from-10x-wiki.md) instead: that ends every connection too.

## If it didn't work
- "Already gone.": that connection had already ended.
- Messages from **Change**: see [Change what an app may reach](change-what-an-app-may-reach.md#if-it-didnt-work).
- "That link doesn't work for you": see [Let an app change a memory bank](allow-an-app.md#if-it-didnt-work).
- An AI app still answers after you disconnected it: start a new chat. If it still answers, sign out everywhere.
