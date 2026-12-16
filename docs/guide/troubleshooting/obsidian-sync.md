# Troubleshooting: Obsidian sync

Messages from the **10x Wiki Sync** plugin in Obsidian, and from 10x Wiki about a device. Setting it up: [Sync Obsidian with a memory bank](../connect/obsidian.md).

The plugin's messages appear as a notice at the top of Obsidian, or in the status bar at the bottom. Click the status bar for the sync log.

## Signing in

<a id="address"></a>
### "That isn't a web address.", "The address must start with https://.", "That address is incomplete."
- **Where:** the plugin's settings, when you sign in.
- **Why:** the address isn't your 10x Wiki's.
- **Fix:** copy it from the bottom of any 10x Wiki page: the AI address without `/mcp`, such as `https://10x-wiki.your-company.workers.dev`. Leave any user name and password out of it.

<a id="sign-in-didnt-finish"></a>
### "Sign-in didn't finish. Start it again." or "Sign-in didn't finish: no code came back."
- **Where:** a notice, after the browser hands you back to Obsidian.
- **Why:** the sign-in was cancelled in the browser, or the hand-back lost its code.
- **Fix:** press **Sign in** again in the plugin's settings.

<a id="sign-in-doesnt-match"></a>
### "No sign-in was started on this device." or "This sign-in link doesn't match the one this device started."
- **Where:** a notice, when Obsidian opens from a sign-in link.
- **Why:** the link came from another device, or from an earlier sign-in. A sign-in only finishes on the device that started it.
- **Fix:** start it again from the plugin's settings on this device. If you didn't start a sign-in at all, don't continue it.

### "The sign-in took too long. Start it again."
- **Where:** a notice, after the browser hands you back.
- **Fix:** start again, and finish in the browser within a few minutes.

<a id="no-hand-back"></a>
### The browser doesn't hand you back to Obsidian
- **Where:** after **Connect** in the browser, most often on a phone.
- **Why:** the browser didn't open the `obsidian://` link.
- **Fix:** sign in again from Obsidian. If it keeps failing, sign in on a computer.

## While syncing

<a id="sign-in-again"></a>
### "10x Wiki: sign in again" or "Your sign-in has ended. Sign in again."
- **Where:** the status bar.
- **Why:** this device's access ended. Someone pressed **Disconnect** or **Sign out everywhere** under Connected apps, or you were removed from 10x Wiki and added back.
- **Fix:** sign in again in the plugin's settings. Your notes are still on this device, and the pairing is kept.

<a id="offline"></a>
### "10x Wiki: offline"
- **Where:** the status bar, sometimes with "(*n* queued)".
- **Why:** Obsidian can't reach your 10x Wiki: no internet, or the address changed.
- **Fix:** nothing, usually. It tries again by itself, and queued changes upload when it can.

<a id="rate-limited"></a>
### "This device is syncing more than 10x Wiki allows. Try again in *n* seconds."
- **Where:** the sync log.
- **Why:** this device sent more requests than its limit: see [Limits](../limits.md#obsidian).
- **Fix:** nothing. It waits and tries again.

<a id="waiting-for-you"></a>
### "10x Wiki: waiting for you"
- **Where:** the status bar, with "*n* notes were deleted. Click to answer." when you hover.
- **Why:** more than 10 notes were deleted within a minute, here or in 10x Wiki. Sync stops before passing that on.
- **Fix:** click it, and say whether the deletions should go through.

<a id="conflicts"></a>
### "10x Wiki: *n* conflicts"
- **Where:** the status bar.
- **Why:** a note changed here and in 10x Wiki at the same time. Both are kept: 10x Wiki's version in the note, and yours as "*name* (conflict *date*)".
- **Fix:** keep what you want in the note, then delete the conflict copy.

<a id="read-only"></a>
### "10x Wiki: synced (read only)"
- **Where:** the status bar.
- **Why:** you're a Viewer on this memory bank, or this device may only read it. Notes download; your changes stay on this device.
- **Fix:** to sync changes up, ask the memory bank's admin to make you a contributor, or press **Change** next to the device under [Connected apps](../web/change-what-an-app-may-reach.md) and tick it under **It may change**.

### "*n* changes here aren't in 10x Wiki: click for the log."
- **Where:** the status bar's hover text.
- **Why:** some notes can't sync: a note over 256 KB, an attachment, a name 10x Wiki doesn't accept, or a note in a memory bank you can only read.
- **Fix:** click it. The sync log names each note and why.

## Settings

### "There's no folder "*name*" in this vault."
- **Where:** a notice, when you pair.
- **Fix:** create the folder, or leave the folder empty to sync the whole vault.

### A memory bank isn't in the list to pair
- **Why:** this device wasn't given it when you signed in.
- **Fix:** press **Change** next to the device under [Connected apps](../web/change-what-an-app-may-reach.md) and tick it.

### "Signed out on this device, but your 10x Wiki couldn't be told."
- **Where:** a notice, after **Sign out**.
- **Why:** Obsidian couldn't reach your 10x Wiki, so the device's access may still be open there.
- **Fix:** press **Disconnect** next to the device under [Connected apps](../web/connected-apps.md).

### "10x Wiki Sync couldn't read its records, so it is comparing your notes with 10x Wiki again."
- **Where:** a notice when Obsidian starts.
- **Fix:** nothing. It compares your notes with 10x Wiki again, and deletes nothing.
