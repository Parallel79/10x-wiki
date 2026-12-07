# Your personal bundle and who can see it

> The full user guide is now in [docs/guide](../guide/index.md). This page is kept for reference.

Source text for the user guides. It explains, in plain words, how privacy works in 10x Wiki for members and for admins. The decision behind it is D37 in `docs/DECISIONS.md`. The rules are in spec sections 3, 5 and 10.

## The short version
Your personal bundle works like your work email inbox.
- It's yours to use. Other members can't see it.
- It belongs to the company, just as your work inbox does.
- An install admin can give someone access to it, or download it with everything else. Each time is recorded in the install's audit log.

These are the same rules Microsoft Exchange uses for a work mailbox.

## For members

### What is my personal bundle?
Everyone who joins your company's 10x Wiki gets a personal bundle. It's a place for your own notes: things you're working on, drafts, and things you've learned. Your AI can save to it and read from it, just like any other bundle.

### Who can see it?
By default, only you. Other members can't see it, search it or read it. Being an install admin gives no role on it either. But an install admin can give someone a role on it (themselves included), or download everything, and each time is recorded in the install's audit log.

### Can that change?
Yes, in two ways. Both are the same as for a work inbox.

1. **An install admin gives someone access.** For example, if you leave the company, your manager may be given access so your notes aren't lost. The admin could give access to themselves, too.
2. **An install admin downloads everything.** Download everything makes a zip of every bundle, personal ones too.

Each grant and each download is recorded in the install's audit log. You won't get a message each time. That's how a work inbox works too, and it's why your bundle says this in its description.

### Will I know if someone changed something?
Yes. If someone given access saves or undoes anything in your bundle, it shows in the bundle's change history under their name, like any change.

### What does my bundle say about this?
Every personal bundle carries this description:

> Your own notes. Other members can't see them. Like a work inbox, it belongs to the company: an install admin can give someone access or download it, and each time is recorded in the install's audit log.

### What shouldn't I keep there?
Treat it like a work inbox. Don't keep anything you wouldn't put in work email.

## For admins

### What an install admin can and can't do

| | Shared bundles | Personal bundles |
|---|---|---|
| Read the content by default | No | No |
| Give someone a role, themselves included | Yes | Yes |
| Where that grant is recorded | The bundle's change history, which its members can see, and the install's audit log | The install's audit log, which install admins can see. The owner isn't sent a message |
| Included in "Download everything" | Yes | Yes |
| Where a download is recorded | The install's audit log | The install's audit log |

### Shared bundles
Every change to who belongs to a shared bundle shows in that bundle's change history, so its members can see it. That includes an admin adding themselves. It is also recorded in the install's audit log.

### The audit log
It records:
- changes to who is a member;
- roles given on personal bundles;
- every "Download everything".

Install admins can read it, and it is kept for the life of the install.

Like change history, the audit log shows what happened. It isn't a tamper-proof record. The install runs in your company's own Cloudflare account, and whoever controls that account controls the data.

### How this compares with Microsoft Exchange

| Microsoft Exchange | 10x Wiki |
|---|---|
| Admins can't open a mailbox by default | Install admins can't read a bundle by default |
| An admin can give someone Full Access. It's logged, and the owner isn't told | An install admin can give someone a role on a personal bundle. It's recorded in the install's audit log, and the owner isn't sent a message |
| eDiscovery can search and export every mailbox, and it's logged | "Download everything" includes personal bundles, and it's recorded in the install's audit log |
| Outlook doesn't tell the owner; companies say it in their own policy | 10x Wiki says it in every personal bundle's description, and on the download page |

Two differences:
- Exchange keeps exports behind a separate eDiscovery role. In 10x Wiki, install admins can download, and every download is recorded.
- Exchange keeps audit records for 90 days or a year, depending on the plan. 10x Wiki keeps them for the life of the install.

## Note for the team (remove before publishing)
As of 4 December 2026, the following are live:
- the no-access default;
- the personal bundle description.

These arrive with member admin and export, and the guide must not ship before they do:
- giving roles on bundles;
- the audit log;
- "Download everything".

Microsoft sources:
- [Audit log activities](https://learn.microsoft.com/en-us/purview/audit-log-activities)
- [Manage mailbox auditing](https://learn.microsoft.com/en-us/purview/audit-mailboxes)
- [Permissions in Exchange Online](https://learn.microsoft.com/en-us/exchange/permissions-exo/permissions-exo)
- [Export search results in eDiscovery](https://learn.microsoft.com/en-us/purview/edisc-search-export)
