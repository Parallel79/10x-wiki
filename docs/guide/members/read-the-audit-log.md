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

![Admin → Audit log: a filter, then each line with its time in UTC and what happened](../images/audit-log-desktop.png)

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
| "ana changed when pages in Leadership count as out of date" | A memory bank admin changed the Health tab's out-of-date setting. See [Check a memory bank](../ai/check-a-memory-bank.md). |
| "sam let AI apps at cursor.sh connect" | An address was added to the AI apps that may connect. See [Allow an AI app](allow-an-ai-app.md). |
| "sam stopped AI apps at cursor.sh connecting" | An address was taken off that list. |
| "ana changed what claude.ai may reach: may now change Team; no longer reads Board" | Someone changed what one of their own AI connections may read or change, without reconnecting. See [Connected apps](../web/connected-apps.md#change-what-it-may-reach). |
| "sam published the skill weekly-pipeline-review v2" | An admin of the skills bank published a skill or a new version. "(drafted and approved by the same person)" follows when they approved their own draft. See [Review and publish a skill](../skills/review-and-publish-a-skill.md). |
| "sam rolled back the skill weekly-pipeline-review v3: rollback to v1's content" | A skill went back to an earlier version's content, as a new version. See [Roll back or retire a skill](../skills/roll-back-or-retire-a-skill.md). |
| "sam retired the skill weekly-pipeline-review (was v3)" | A skill was taken out of use. |
| "sam rolled back the skill weekly-pipeline-review v4: reinstated with v3's content" | A skill that was out of use was brought back. |

A **Failed** mark means the action was recorded but then didn't happen.

## Good to know
- The audit log records:
  - membership and roles, in the install and in each memory bank;
  - memory banks created and restored, downloads and clone links;
  - settings: the word for memory banks, AI apps allowed to connect, and each memory bank's out-of-date setting;
  - changes to what a connection may reach;
  - skills published, rolled back and retired.
- It doesn't record page edits: those are in each memory bank's History. Skill drafts are in **Skills** → **Activity**.
- The **Show** filters cover memberships, memory banks and downloads. Lines about settings, reach and skills show under **Everything**.
- It's kept for the life of the install. It's a record for visibility, not a tamper-proof audit trail.
- It's included in every [download](../export/download-everything.md), as `audit-log.json`.
- If it's empty: "Nothing here yet". "Membership changes, role grants, new memory banks, downloads, clone links and restores are recorded here."
