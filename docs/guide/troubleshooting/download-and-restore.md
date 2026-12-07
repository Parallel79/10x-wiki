# Troubleshooting: download and restore

## Download everything

### "The audit log isn't answering, so nothing was downloaded. Try again in a minute."
- **Why:** each download is recorded before it starts. If it can't be recorded, nothing is downloaded.
- **Fix:** try again in a minute.

### The download stopped part-way
- The audit log shows it with **Didn't finish**, and it doesn't count as the last download.
- **Fix:** start it again and keep the tab open until your browser says it's done.

## Clone link

### "No clone link was made."
Followed by one of:
- "There's no such memory bank." Reload and choose again.
- "This storage keeps no history that git can fetch." Clone links aren't available on this install.
- "The audit log isn't answering, so nothing was changed. Try again in a minute."

## Restore
On the web, these all begin **Nothing was restored.**: nothing was created or changed.

### Wrong file
| Message | Fix |
|---|---|
| "That zip is larger than 32 MB." | A restore takes up to 32 MB. Use a smaller download, or ask Parallel79. |
| "This file isn't a zip, or it's damaged. Choose the zip that Download everything gave you." | Download it again from the original place. |
| "This zip has no manifest.json, so it isn't a 10x Wiki download. Choose the zip that Download everything gave you." | Use the zip exactly as Download everything gave it. Don't unzip and re-zip it. |
| "This zip wasn't made by 10x Wiki's Download everything, so it can't be restored." | Same as above. |
| "This zip was made by a newer version of 10x Wiki. Update this install first, then restore it." | [Update](../install/update-10x-wiki.md), then restore. |
| "This zip's manifest.json is damaged, so it can't be restored." (or "…lists no memory banks", "…has a memory bank it can't read", "…names the same folder twice", "…is too large to be one 10x Wiki wrote") | The zip was changed or damaged. Use another download. |
| "This zip holds no memory banks." | Use another download. |
| "That memory bank isn't in this zip. Choose one from the list." | Choose from the list shown. |

### "Choose the memory bank to restore."
- **Why:** "This zip holds more than one memory bank."
- **Fix:** choose one, choose the zip again ("Browsers forget a chosen file once the page changes"), and press **Restore**.

### A zip changed after download
These mean the zip was repacked, edited or damaged. Restore only takes zips exactly as Download everything made them:
- "This zip is split into parts. Choose a zip that is one file."
- "This zip is in a format for very large archives (zip64) that a restore doesn't take."
- "This zip is password-protected. Choose the zip as Download everything gave it."
- "This zip uses a kind of compression a restore doesn't take. …"
- "This zip has file names in an encoding a restore doesn't take."
- "This zip has links in it, so it can't be restored."
- "This zip has something in it that isn't a file or a folder, so it can't be restored."
- "This zip has the same file twice, so it can't be restored."
- "This zip's file records don't agree with each other, so it can't be restored."
- "This zip says a file unpacks to far more than compression allows. It looks like a zip bomb, so it can't be restored."
- "This zip's files overlap each other. It looks like a zip bomb, so it can't be restored."
- "This zip has *n* files; a restore takes at most 5000."
- "Nothing was restored. *path* couldn't be unpacked: …"

### "Nothing was restored. This zip has files that can't be restored: …"
- **Why:** files outside `memory/` and `raw/`, unsafe names, text that isn't UTF-8, or a memory bank over 32 MB. The list names them.

### "Nothing was restored. These files don't follow the page rules: …"
### "Nothing was restored. Pages cite sources that aren't in the zip: …"
- **Why:** the pages in the zip were edited by hand after download.
- **Fix:** use an unedited download.

### "Storage didn't answer. Nothing else changed. Try the restore again; the empty memory bank can stay or be ignored."
- **Why:** the new memory bank was made, but its content couldn't be written.
- **Fix:** run the restore again. The empty memory bank does no harm.

### After a restore, nobody can see it
- **Why:** "Nobody here has a role on it yet." Roles come back only for people who are members of this install, and the person restoring gets none.
- **Fix:** give someone a role from its Members tab ([Add someone to a memory bank](../members/add-someone-to-a-memory-bank.md)).
