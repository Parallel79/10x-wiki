# Restore a memory bank from a zip

**Who this is for:** install admins bringing a memory bank back from a download, for example after something was lost, or to move it to another 10x Wiki.
**Role needed:** install admin.

> **Not yet verified on a live install.** Restore was tested on real storage from a local copy of the app, not yet through a deployed install with real sign-in (D61).

A restore always makes a **new** memory bank. "Nothing that's already here is changed."

## Before you start
- A zip that **Download everything** gave you, of up to **32 MB**.
- Know which memory bank in it you want back.

## Steps
1. Open the account menu → **Admin** → **Download**.
2. Under **Restore a memory bank from a zip**, press **Restore a memory bank from a zip**.
3. Read the page. Then, under **Zip file**, choose the zip.
4. Press **Restore**.
5. If the zip holds more than one memory bank, you see "Choose the memory bank to restore." Choose the memory bank and the zip again ("Browsers forget a chosen file once the page changes"), then press **Restore**.

## What you should see
- "Restored *name*", with its pages and sources restored as one change.
- If the name was taken: "A memory bank called *name* is already here, so the restored one has a new name": "*name* (restored *date*)".
- Roles come back for people who are members of this 10x Wiki. Anyone else is listed, so you can invite them, then give them a role from the memory bank's Members tab.
- A personal memory bank comes back as personal, with its owner.
- **You get no role on it.** "As for any memory bank, you can't read it unless you have a role on it." If nobody has a role: "Nobody here has a role on it yet. Give someone a role from its Members tab."
- The log keeps its old lines, plus a "restore" line. The audit log records "*you* restored memory bank *name* from a download".

## If it didn't work
"Nothing was restored." means exactly that: nothing was created. The reason follows, such as:
- "This zip wasn't made by 10x Wiki's Download everything, so it can't be restored."
- "This zip was made by a newer version of 10x Wiki. Update this install first, then restore it."
- "That zip is larger than 32 MB."

Every message: [Download and restore](../troubleshooting/download-and-restore.md).
