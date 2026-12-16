# Personal memory banks

**Who this is for:** every member (what your personal memory bank is and who can see it), and install admins (how to give access to one).
**Role needed:** to read this, none. To give someone access to a personal memory bank: install admin.

## What it is
Every member has one, called "Personal (*your email*)". It's made the first time you open 10x Wiki or ask your AI to list your memory banks.

It holds your own notes: what you file from your own chats, drafts, things not yet ready for a shared memory bank. You're its **Admin**.

## Who can see it
- **By default, only you.** Other members can't see it, search it or read it.
- **It belongs to the company, like a work inbox.** Its description says so: "Your own notes. Other members can't see them. Like a work inbox, it belongs to the company: an install admin can give someone access or download it, and each time is recorded in the install's audit log."
- An **install admin** can see it in two ways:
  1. **By giving someone a role on it,** themselves included. Each grant is recorded in the install's audit log, which install admins can read. You aren't notified each time.
  2. **By downloading everything.** The download includes every personal memory bank, and is recorded in the audit log.
- Changes anyone makes with that access appear in your memory bank's history under their name.
- You can't share it yourself. Shared work belongs in a shared memory bank.

Anyone given a role on your personal memory bank sees it described as "Personal notes of *you*."

<a id="what-not-to-keep"></a>
## What shouldn't I keep there?
Treat it like a work inbox. Don't keep anything you wouldn't put in work email: it belongs to the company, and it's in every download.

<a id="like-exchange"></a>
## How this compares with a work mailbox
The rules are the ones Microsoft Exchange uses for a work mailbox:

| Microsoft Exchange | 10x Wiki |
|---|---|
| Admins can't open a mailbox by default | Install admins can't read a memory bank by default |
| An admin can give someone Full Access. It's logged, and the owner isn't told | An install admin can give someone a role on a personal memory bank. It's recorded in the audit log, and the owner isn't sent a message |
| eDiscovery can search and export every mailbox, and it's logged | Download everything includes personal memory banks, and it's recorded in the audit log |
| Outlook doesn't tell the owner; companies say it in their own policy | 10x Wiki says it in every personal memory bank's description, and on the download page |

Two differences:
- Exchange keeps exports behind a separate eDiscovery role. In 10x Wiki, install admins can download, and every download is recorded.
- Exchange keeps audit records for 90 days or a year, depending on the plan. 10x Wiki keeps them for the life of the install.

## Steps: give someone access to a personal memory bank (install admins)
1. Open the account menu → **Admin** → **Memory banks**.
2. Find "Personal (*email*)". The line says "Owner: *name* · giving anyone a role here is recorded in the audit log".
3. Press **Members** on that row.
4. Under **Add someone**, type the email and choose a role. Press **Add**.

## What you should see
- The person is listed under Members, and can open the personal memory bank.
- The audit log shows "*you* gave *email* *role* on Personal (*owner*)", marked **Personal**. The filter "Personal memory bank access" shows only these.

## If it didn't work
- "Only an install admin can give someone access to a personal memory bank."
- "The owner of a personal memory bank always keeps Admin on it."
- "The owner can't be removed from their personal memory bank."

## Related
- [Security and privacy](../security-and-privacy.md)
- [Read the audit log](read-the-audit-log.md)
