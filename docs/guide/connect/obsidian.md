# Sync Obsidian with a memory bank

**Who this is for:** members who keep notes in Obsidian and want them in a memory bank, for their team and their AI apps.
**Role needed:** member of this 10x Wiki. To sync your changes up, Contributor or Admin on the memory bank. A Viewer's notes download only.

> **Not yet verified.** The plugin and the server have been tested against each other, but not yet in a week of live use. The plugin is a pilot: you install it with BRAT, not from Obsidian's own list of plugins.

The **10x Wiki Sync** plugin keeps one folder of your Obsidian vault in two-way sync with one memory bank. The plugin calls a memory bank a "vault".

## Before you start
- Obsidian 1.11.4 or later, on a computer, iPhone, iPad or Android.
- Your 10x Wiki's address, such as `https://10x-wiki.your-company.workers.dev`. It's the start of the AI address at the bottom of every page, without `/mcp`.
- The work email you were invited with. Cloudflare emails a code to it, unless you sign in with Google.

## Install the plugin
1. In Obsidian, open **Settings** → **Community plugins**. Install **BRAT** and turn it on.
2. In BRAT's settings, choose **Add beta plugin** and enter `Parallel79/10x-wiki-obsidian`.
3. Under **Community plugins**, turn on **10x Wiki Sync**.

## Sign in
1. Open **Settings** → **10x Wiki Sync**. Enter your 10x Wiki's address.
2. Optional: name this device, such as "laptop". 10x Wiki lists it as "Obsidian on laptop".
3. Press **Sign in**. Your browser opens a 10x Wiki page: "Connect **Obsidian** to your 10x Wiki?"
4. Check you just pressed Sign in in Obsidian ("Continue only if you just started connecting 10x Wiki Sync in Obsidian."). Press **Continue**.
5. Type your email and the code Cloudflare sends you (or press **Google**, if your company turned it on).
6. Choose what this device may reach, as for an AI app: which memory banks it may read, and which it may change. Tick the one you'll sync under **It may change**. Press **Connect**. The skills bank isn't offered: Obsidian never syncs it.
7. The browser hands you back to Obsidian. Settings says "Signed in as *your email*".

You never type a password or a key into Obsidian.

## Pair a folder with a memory bank
1. Under **Pair with a 10x Wiki vault**, choose the memory bank. Each one says what you can do there: read, edit or admin.
2. Choose the Obsidian folder to sync, or leave it empty for the whole vault.
3. Optional: list what not to sync, one pattern per line, such as `Journal/**`.
4. Press **Preview**. It lists what would download, upload, stay as it is, and conflict. Nothing changes yet.
5. Press **Start sync**. With more than 500 notes to move, it asks once more.

## What you should see
- Your notes in the memory bank's pages, in the web app. A note without properties shows as a plain note: see [Read a page](../web/read-a-page.md#obsidian-notes).
- Each upload in the memory bank's History, marked **Obsidian** with your device's name.
- Under **Connected apps** in the web app, the device in its own **Obsidian** section, with what it may reach.
- In Obsidian's status bar: **synced**, **syncing**, **offline**, **n conflicts**, **waiting for you** or **error**. Click it for the sync log.

## Good to know
- **Changes go up about five seconds after you make them.** Changes from the web app, a teammate or an AI arrive within a minute while Obsidian is open.
- **Nothing is overwritten.** If a note changed on both sides, it keeps 10x Wiki's version, and yours is saved beside it as "*name* (conflict *date*)". Keep what you want, then delete the copy.
- **Deleting a note here deletes it in the memory bank,** where History and Undo bring it back. A note deleted in 10x Wiki goes to Obsidian's trash. If more than 10 notes are deleted within a minute, sync stops and asks first.
- **What doesn't sync:** attachments (pictures, PDFs, Canvas), Obsidian's settings and trash, the memory bank's own `index.md` and `log.md`, notes over 256 KB, and names 10x Wiki doesn't accept. Each is listed once in the sync log.
- **If you can only read the memory bank,** notes download, and your changes stay on this device.
- The plugin talks only to your 10x Wiki's address. It sends nothing anywhere else.
- Each device signs in on its own. Its sign-in is kept in Obsidian's secret storage, not in your vault's files.
- A device can sync, but can't use the AI tools. An AI app can't use the sync.
- The limits are in [Limits](../limits.md#obsidian).

## Stop syncing
- **Sign out** in the plugin's settings ends this device's access. Or press **Disconnect** next to it under [Connected apps](../web/connected-apps.md). Your notes stay on both sides.
- **Unpair** stops syncing that folder. Pairing again starts with a preview.

## If it didn't work
- **"This device is syncing more than 10x Wiki allows. Try again in *n* seconds."**: it made too many requests. It tries again by itself.
- **The status bar says "sign in again"**: the sign-in ended. For example, you were removed and added back, or someone pressed **Sign out everywhere**. Sign in again.
- **A memory bank isn't in the list to pair:** this device wasn't given it. Press **Change** next to the device under [Connected apps](../web/change-what-an-app-may-reach.md).
- **Your changes don't upload:** you're a Viewer there, or the device may only read it. The sync log says which.
- **The browser doesn't hand you back to Obsidian,** most often on a phone: try signing in again from Obsidian. If it keeps failing, sign in on a computer.

## Related
- [Connected apps](../web/connected-apps.md)
- The plugin's own page: [Parallel79/10x-wiki-obsidian](https://github.com/Parallel79/10x-wiki-obsidian)
