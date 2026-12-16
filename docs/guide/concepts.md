# Concepts

The ideas behind 10x Wiki. Each heading below is stable, so you can link to it (for example `concepts.md#roles`).

## Install
One copy of 10x Wiki, running in one company's Cloudflare account, at one address such as `https://10x-wiki.your-company.workers.dev`. Everything in this guide happens inside one install. "This 10x Wiki" in the app means your install.

## Memory bank
A **memory bank** holds what your company knows about one subject: for example "Leadership", "Sales playbook" or "Product".
- Each memory bank has a name, a line on what goes in it, and a line on who it's for.
- People see only the memory banks they have a role on.
- "Memory bank" is the default word. An install admin can change it ([Name your memory banks](install/name-your-memory-banks.md)).
- The technical name is **bundle**. AI tools say `bundle` (for example `list_bundles`), web addresses start with `/b/`, and downloads have a `bundles/` folder.

## Personal memory bank
Every member gets one, called "Personal (*their email*)". It's made the first time they open 10x Wiki or ask their AI to list their memory banks.
- Other members can't see it.
- Like a work inbox, it belongs to the company. An install admin can give someone (themselves included) a role on it, or download it. Each time is recorded in the install's audit log. See [Personal memory banks](members/personal-memory-banks.md).

## Page
A page is one wiki article, such as "Pricing for the pilot".
- Pages live in the memory bank's `memory/` folder. They can be in folders, such as `memory/people/ana-ruiz.md`.
- Every page has a **title** and a one-line **description**. It also has a few other properties set when it was filed: its kind, its sources, and when and how it was filed.
- In the web app you can edit the title, the description and the text. The other properties are locked: "Kept exactly as filed. Ask your AI to change it."

## Source (raw files)
A **source** is what a page came from: meeting notes, a transcript, a document. It's kept as it arrived, in the memory bank's `raw/` folder.
- Sources are read-only. Nobody edits them, not even an admin.
- A memory bank admin can remove a source. The removal is a change in history and can be undone.
- A page can also cite another page, or a conversation or web edit ("Written on *date*, in a conversation or the web app").

## Generated pages
10x Wiki writes two pages itself, after every change:
- **The index** (`memory/index.md`): the list of pages, with each title and description. Opening it takes you to the memory bank's page list.
- **The log** (`memory/log.md`): one line per change. It's shown read-only as "Full log", and in the right panel as "Log".

Nobody edits these pages, people or AI. They don't appear in the left panel's tree.

## Member
A **member** is someone on this 10x Wiki's member list. Only members can sign in, on the web or through an AI app.
- An install admin adds people by **inviting** them. No email is sent: the admin sends the sign-in link themselves.
- Removing someone from the install ends their web and AI sessions straight away.

## Roles
There are two kinds of role.

**Install role**, for the whole 10x Wiki:

| Role | Can do |
|---|---|
| **Member** | Sign in, use the memory banks they have a role on, and have a personal memory bank. |
| **Admin** (install admin) | Everything a member can. Also: invite and remove people, set install roles, create memory banks and the skills bank, manage the members of any memory bank (personal ones too), choose which AI apps may connect, read the audit log, download everything, get clone links, restore, check Health, change Settings, set up and repair sign-in. |

**Memory bank role**, for one memory bank:

| Role | Can do |
|---|---|
| **Viewer** | Read, search and see history. |
| **Contributor** | Everything a viewer can, plus edit, create and delete pages, and undo changes. Their AI can save and undo. |
| **Admin** (memory bank admin) | Everything a contributor can, plus manage this memory bank's members (shared memory banks only) and remove a source. |

**How the two fit together:**
- An install admin has no role on a memory bank by default, so they can't read it straight away. They can give themselves a role. That is recorded in the audit log and, for a shared memory bank, in its history, where its members see it.
- A memory bank always has at least one Admin, and the install always has at least one install Admin.
- The owner of a personal memory bank is always its Admin and can't share it. Only an install admin can give someone a role on it.
- Your AI acts as you. It can never do more than your role allows, and you can give it less: see [Connection and reach](#connection-and-reach).

## Connection and reach
A **connection** is one AI app signed in as you. Each one has its own **reach**: which memory banks it may read and which it may change.
- You choose the reach when you connect. By default the app reads every memory bank you can read and changes only your personal one.
- Reach never adds to your role. A memory bank you can only view can't be ticked to change.
- Change it any time, without reconnecting: [Connected apps](web/connected-apps.md#change-what-it-may-reach). When your AI is stopped by its reach, it gives you a link to the Allow page, where you can let it save there.
- Only you change your connections' reach. An install admin can disconnect them.
- Install admins choose which AI apps may connect at all, by address: [Allow an AI app](members/allow-an-ai-app.md).

## Unreviewed sources
Your AI answers from pages first. When the pages don't answer, it can search the text of sources. Sources are **unreviewed**: no page has checked them. An answer drawn from one says so, cites the source, and offers to file it as a page.

## Obsidian notes
People can sync an Obsidian vault with a memory bank. Their notes become pages, as they are:
- A **plain note** has no properties. The web app shows it, with its `[[wiki links]]` and callouts, but doesn't edit it: change it in Obsidian or through your AI.
- Attachments (pictures, PDFs) aren't synced.
- A change from Obsidian is in history like any other, marked **Obsidian**.

## Company skills
A **skill** is instructions your company approved for one task, such as a weekly pipeline review. An **agent** is a role that names the skills it uses.
- They live in the **skills bank**, one per install. Every member reads its published skills.
- A contributor or admin of the skills bank proposes a **draft**, in the web app or through their AI. An admin of the skills bank **publishes** it. Until then, no one's AI uses it.
- Your AI follows a skill when the task fits, but never against what you ask, or the rules for saving.
- A published skill can be rolled back to an earlier version or retired. See [Use a company skill](skills/use-a-company-skill.md).

## Change
A **change** is one saved edit to a memory bank. It can touch one page or many: an AI filing a meeting may add a source and update five pages in one change.
- A change is all or nothing. Either every page in it is saved, or none is.
- Every change records **who** made it, **when**, **why** (a one-line summary) and **how**:
  - **AI**: through an AI app;
  - **Web**: in the web app;
  - **Obsidian**: synced from an Obsidian vault, with the device's name;
  - **Members**: a membership change;
  - **Scheduled**: an unattended run. This is a planned feature, not built yet ([Coming later](coming-later.md)).

## History
The list of changes to a memory bank, or to one page, newest first. Everyone with a role sees it. See [See history](web/see-history.md).

History shows what happened and who did it. It's not a tamper-proof audit record.

## Undo
**Undo** reverses a change by making a new change that puts the pages back as they were.
- The undo appears in history too, and can itself be undone.
- Undo is refused if a later change edited the same pages. Undo that later change first.
- Undoing a change that filed a source keeps the source. A source the change removed comes back.
- Membership changes can't be undone this way. Change the role back instead.

## Stale save
Two people (or a person and an AI) can edit the same page at once. The first save wins. The second is refused as **stale**, and nothing is lost: your text stays in the editor, and you choose to save over theirs or discard yours. See [Edit a page](web/edit-a-page.md#if-someone-else-changed-the-page).

## Audit log
The install's own record of who invited, removed or gave roles to whom, who created memory banks, and who downloaded, cloned or restored. It also records settings, changes to what a connection may reach, and skills published, rolled back or retired. Only install admins can read it. See [Read the audit log](members/read-the-audit-log.md).

## Download
A zip of everything in the install, made by an install admin when they choose. It's **your company's own copy**: nothing makes it for you. See [Download everything](export/download-everything.md).

## Related
- [Glossary](glossary.md)
- [Security and privacy](security-and-privacy.md)
