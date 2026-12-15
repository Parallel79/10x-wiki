# Troubleshooting: reading and access

<a id="no-access"></a>
### "You don't have access to that memory bank, or it doesn't exist"
Also, from an AI: "Refused (no_access): You don't have access to that memory bank, or it doesn't exist."
- **Why:** you have no role on that memory bank. 10x Wiki gives the same answer whether or not it exists, so nobody can find out which memory banks exist. Install admins get this too for memory banks they have no role on.
- **Fix:** "If you need it, ask the memory bank's admin to add you." An install admin can see who its admins are in **Admin → Memory banks**.

<a id="not-in-any"></a>
### "You're not in any memory bank yet"
- **Why:** you have no role on a shared memory bank.
- **Fix:** "Ask an admin to add you to one." Your personal memory bank still works.

<a id="cant-do-that"></a>
### "You can't do that here"
For example: "You're a Viewer in *memory bank*, so you can read here but not change pages."
- **Why:** your role doesn't allow it.
- **Fix:** ask the memory bank's admin for a higher role ([Change a role](../members/change-a-role.md)).

<a id="read-only"></a>
### "You can read this memory bank but not change it. Ask its admin to make you a contributor."
- **Why:** you (or your AI) tried to save or undo as a Viewer.
- **Fix:** ask the memory bank's admin to make you a Contributor.

<a id="sources-need-contributor"></a>
### "Searching this memory bank's sources needs a contributor or admin role. Its pages can still be read."
From an AI, after "Refused (no_access): ".
- **Why:** you're a Viewer on that memory bank. Searching the sources in raw/ needs Contributor or Admin. (An AI connection set to read only doesn't cause this: your own role is what counts.)
- **Fix:** the AI can still answer from the pages, and read a source you name by its path. If you need source search, ask the memory bank's admin to make you a Contributor.

### "Only the memory bank's admins can do that."
- **Why:** removing a source or managing members needs the Admin role on that memory bank.

### "Only an install admin can do that."
- **Why:** the action is for install admins only (Admin pages, creating memory banks, downloads, settings).

<a id="no-such-page"></a>
### "There's no page *path* in *memory bank*"
Also, from an AI: "There is no page *path* in this memory bank. Read memory/index.md for the list."
- **Why:** the page was renamed or deleted, or the link or path is wrong.
- **Fix:** press **Open the index** and find it there, or check History to see if it was deleted (Undo brings it back).

### "There is no source *path* in this memory bank."
- **Why:** the source was removed, or the path is wrong. Pages that cite a removed source keep their link text, but the link no longer opens it.

<a id="nothing-here"></a>
### "There's nothing here"
- **Why:** the address doesn't exist.
- **Fix:** "Check the address, or start from your memory banks."

<a id="bad-link"></a>
### "This link can't be opened"
- **Why:** "Only web and email links can be followed from a page." The page links to something else, such as a file on someone's computer.

<a id="storage-not-answering"></a>
### "Storage isn't answering right now"
- **Why:** Cloudflare's storage didn't answer. "Nothing is lost."
- **Fix:** press **Try again** in a minute. If it lasts, an install admin checks [Health](../install/check-health.md) and [cloudflarestatus.com](https://www.cloudflarestatus.com).

<a id="something-went-wrong"></a>
### "Something went wrong"
- **Why:** an unexpected error. "Nothing was changed."
- **Fix:** "Try again, and if it keeps happening tell your install's admin."
