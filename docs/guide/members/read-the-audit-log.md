# Read the audit log

**Who this is for:** install admins checking who gave access to what, and who downloaded.
**Role needed:** install admin.

## Before you start
- You're signed in as an install admin.

## Steps
1. Open the account menu → **Admin**.
2. Choose the **Audit log** tab.
3. Optional: under **Show**, choose a filter, then press **Show**:
   - **Everything**
   - **Personal memory bank access**
   - **Members and roles**
   - **Memory banks created**
   - **Downloads, clone links and restores**
4. At the bottom, press **Older entries** to see more. Entries come 50 at a time.

## What you should see
One line per event, newest first, with a time in UTC:

| Line | Means |
|---|---|
| "sam invited ana@… as Member" | An install admin invited someone. |
| "sam made ana@… install Admin" | An install role changed. |
| "sam removed ana@… from the install" | Someone was removed from 10x Wiki. |
| "ana gave bo@… Contributor on Leadership" | A memory bank role was given or changed. Marked **Personal** for a personal memory bank. |
| "ana removed bo@… from Leadership" | Someone was removed from a memory bank. |
| "sam created memory bank Leadership" | A memory bank was created. |
| "sam downloaded everything, personal memory banks included" | Download everything. "Didn't finish" if it stopped part-way. |
| "sam got a clone link for Leadership" | A clone link was made. |
| "sam restored memory bank Leadership from a download" | A restore. |
| "sam changed what memory banks are called" | The word for memory banks was changed in Settings. |
| "sam let AI apps at cursor.sh connect" | An address was added to the AI apps that may connect. See [Allow an AI app](allow-an-ai-app.md). |
| "sam stopped AI apps at cursor.sh connecting" | An address was taken off that list. |

A **Failed** mark means the action was recorded but then didn't happen.

## Good to know
- The audit log records membership, roles, memory banks, downloads, clone links, restores and settings. It doesn't record page edits: those are in each memory bank's History.
- It's kept for the life of the install. It's a record for visibility, not a tamper-proof audit trail.
- It's included in every [download](../export/download-everything.md), as `audit-log.json`.
- If it's empty: "Nothing here yet". "Membership changes, role grants, new memory banks, downloads, clone links and restores are recorded here."
