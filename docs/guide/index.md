# 10x Wiki user guide

10x Wiki is your company's shared memory. It lives in **your own Cloudflare account**. People read and edit it in a web app. Their AI apps (Claude, ChatGPT and others) read it and save to it too.

This guide is for everyone who uses 10x Wiki, and for the AI agents that help them.

## What it is
- Knowledge is kept in **memory banks**. Each one holds what your company knows about one subject, such as "Leadership" or "Sales playbook".
- A memory bank holds **pages** (the wiki) and **sources** (the notes, transcripts and documents the pages came from).
- People read and edit pages in the web app. AI apps connect to the same memory banks and follow the same rules.
- Every change is recorded with who made it and when. Every change can be undone.
- Your company runs it. Parallel79 never hosts your data.

"Memory bank" is the default word. An install admin can choose another word, such as "team space" ([Name your memory banks](install/name-your-memory-banks.md)). The technical name is **bundle**: AI tools, web addresses (`/b/…`) and downloads use it.

## Get started
New here? [Get started](get-started.md) takes you from nothing to your AI answering from your memory banks, in three steps:

1. **[Install and set up](get-started.md#step-1-install-and-set-up)**, if you're the person installing: fork, deploy to Cloudflare, set up sign-in, invite people. About 30 minutes.
2. **[Sign in on the web](get-started.md#step-2-sign-in-on-the-web)**, with your work email.
3. **[Connect your AI app](get-started.md#step-3-connect-your-ai-app)**, Claude, ChatGPT or another, to your 10x Wiki's address ending in `/mcp`.

Invited by an install admin? Start at step 2.

## Who it's for
- **Small teams** who want one place for decisions, people, projects and processes, written and kept up to date with the help of AI.
- **The person who installs it** (usually someone comfortable in a Cloudflare dashboard, not a programmer).
- **Install admins**, who invite people and keep it healthy.
- **Everyone else**, who reads, searches and edits, on the web or through their AI.

## Status: read this first
- **Nobody backs it up for you.** 10x Wiki stores memory banks in Cloudflare Artifacts, and nothing copies them anywhere else. Your company downloads its own copy, by hand. [Download everything](export/download-everything.md) explains how. Keep that copy outside Cloudflare.
- Features that are planned but not built are on [Coming later](coming-later.md). Steps that haven't been tried live yet are marked **Not yet verified**.

## Find what you need

| If you want to… | Start here |
|---|---|
| See what's new, and what to know after an update | [Release notes](whats-new.md) |
| Set it up from the start | [Get started](get-started.md) |
| Know what it costs and what you need | [What it costs](start-here/what-it-costs.md), [Before you begin](start-here/before-you-begin.md) |
| Understand the words | [Concepts](concepts.md), [Glossary](glossary.md) |
| Choose names before you set up | [Naming your wiki](start-here/naming-your-wiki.md) |
| Install it, or finish setting it up | [Install from GitHub](install/install-from-github.md), [Install 10x Wiki](install/install-10x-wiki.md), [Set up sign-in](install/set-up-sign-in.md), [Install with your agent](install-with-your-agent.md) (not available yet) |
| Connect your AI app | [Claude](connect/claude.md), [ChatGPT](connect/chatgpt.md), [Other AI apps](connect/other-mcp-clients.md), [Obsidian](connect/obsidian.md) |
| Let an AI app change a memory bank | [Change what an app may reach](web/change-what-an-app-may-reach.md), [Let an app change a memory bank](web/allow-an-app.md) |
| Use the web app | [Find your way around](web/find-your-way-around.md) |
| Ask your AI to read or save | [What to ask your AI](ai/what-to-ask.md), [Start a conversation](ai/start-a-conversation.md) |
| Add people, give roles | [Invite someone](members/invite-someone.md), [Change a role](members/change-a-role.md) |
| File a meeting | [File a meeting](meetings/file-a-meeting.md), [File meetings on a schedule](meetings/file-meetings-on-a-schedule.md) |
| Share how your company does things with everyone's AI | [Use a company skill](skills/use-a-company-skill.md), [Make the skills bank](skills/make-the-skills-bank.md), [Write a skill](skills/write-a-skill-in-the-web.md) |
| Keep your own copy | [Download everything](export/download-everything.md) |
| Fix a message you got | [Troubleshooting](troubleshooting/index.md) |
| Know who can see what | [Security and privacy](security-and-privacy.md) |
| Know the limits | [Limits](limits.md), [FAQ](faq.md) |

## All pages

The same groups as the menu.

### Release notes

[Release notes](whats-new.md)

### Get started

[Get started](get-started.md) · [Concepts](concepts.md)

**1. Install and set up:** [Before you begin](start-here/before-you-begin.md) · [What it costs](start-here/what-it-costs.md) · [Naming your wiki](start-here/naming-your-wiki.md) · [Install from GitHub](install/install-from-github.md) · [Set up sign-in](install/set-up-sign-in.md) · [Invite your first members](install/invite-your-first-members.md)

**2. Sign in on the web:** [Sign in and out](web/sign-in-and-out.md) · [Find your way around](web/find-your-way-around.md)

**3. Connect your AI app (MCP):** [Connect Claude](connect/claude.md) · [Connect ChatGPT](connect/chatgpt.md) · [Connect another AI app](connect/other-mcp-clients.md) · [Check the connection](ai/check-the-connection.md) · [What to ask your AI](ai/what-to-ask.md)

### Use 10x Wiki

**Work through your AI:** [Start a conversation](ai/start-a-conversation.md) · [Find your memory banks](ai/find-your-memory-banks.md) · [Ask a question](ai/ask-a-question.md) · [Save from a conversation](ai/save-from-a-conversation.md) · [Add a source](ai/add-a-source.md) · [File a meeting](meetings/file-a-meeting.md) · [File meetings on a schedule](meetings/file-meetings-on-a-schedule.md) · [See what changed](ai/see-what-changed.md) · [Undo with your AI](ai/undo-with-your-ai.md) · [Check a memory bank](ai/check-a-memory-bank.md)

**Use the web app:** [Browse](web/browse.md) · [Search](web/search.md) · [Read a page](web/read-a-page.md) · [Edit a page](web/edit-a-page.md) · [Create a page or folder](web/create-a-page-or-folder.md) · [Delete a page](web/delete-a-page.md) · [See history](web/see-history.md) · [Undo a change](web/undo-a-change.md) · [Use it on your phone](web/use-it-on-your-phone.md) · [Keyboard shortcuts](web/keyboard-shortcuts.md)

**Your AI connections:** [Reconnect your AI](connect/reconnect.md) · [Connected apps](web/connected-apps.md) · [Change what an app may reach](web/change-what-an-app-may-reach.md) · [Let an app change a memory bank](web/allow-an-app.md) · [Sync Obsidian](connect/obsidian.md)

**Company skills:** [Use a company skill](skills/use-a-company-skill.md) · [Company agents](skills/company-agents.md) · [Propose a skill with your AI](skills/propose-a-skill.md) · [Browse the company's skills](skills/browse-skills.md) · [Write a skill in the web app](skills/write-a-skill-in-the-web.md)

### Manage it (admins)

**A memory bank (memory bank admins):** [Add someone to a memory bank](members/add-someone-to-a-memory-bank.md) · [Change a role](members/change-a-role.md) · [Remove someone from a memory bank](members/remove-someone-from-a-memory-bank.md) · [Remove a source](web/remove-a-source.md)

**People and memory banks (install admins):** [Invite someone](members/invite-someone.md) · [Remove someone from 10x Wiki](members/remove-someone-from-10x-wiki.md) · [Create a memory bank](members/create-a-memory-bank.md) · [Personal memory banks](members/personal-memory-banks.md) · [Name your memory banks](install/name-your-memory-banks.md) · [Allow an AI app](members/allow-an-ai-app.md) · [Read the audit log](members/read-the-audit-log.md)

**The skills bank:** [Make the skills bank](skills/make-the-skills-bank.md) · [Review and publish a skill](skills/review-and-publish-a-skill.md) · [Roll back or retire a skill, or bring one back](skills/roll-back-or-retire-a-skill.md) · [Import a skill pack](skills/import-a-skill-pack.md) · [Check the skills bank's health](skills/check-skills-health.md)

**Run your install (install admins):** [Check health](install/check-health.md) · [Repair sign-in](install/repair-sign-in.md) · [Let people sign in with Google](install/sign-in-with-google.md) · [Update 10x Wiki](install/update-10x-wiki.md) · [Brand the sign-in page](install/brand-the-sign-in-page.md) · [Install 10x Wiki](install/install-10x-wiki.md)

**Copies of your data:** [Download everything](export/download-everything.md) · [Clone a memory bank](export/clone-a-memory-bank.md) · [Restore a memory bank](export/restore-a-memory-bank.md)

### Help and reference

**Troubleshooting (by exact message):** [Troubleshooting home](troubleshooting/index.md) · [Signing in](troubleshooting/signing-in.md) · [Connecting your AI](troubleshooting/connecting-your-ai.md) · [Reading and access](troubleshooting/reading-and-access.md) · [Saving and editing](troubleshooting/saving-and-editing.md) · [Undo](troubleshooting/undo.md) · [Members and memory banks](troubleshooting/members-and-memory-banks.md) · [Download and restore](troubleshooting/download-and-restore.md) · [Setup, install and health](troubleshooting/setup-install-and-health.md) · [Obsidian sync](troubleshooting/obsidian-sync.md)

**Reference:** [Security and privacy](security-and-privacy.md) · [Limits](limits.md) · [Questions people ask](faq.md) · [Glossary](glossary.md) · [Coming later](coming-later.md)

**For agents:** [How to guide a person](for-agents.md) · [Tools reference](ai/tools.md) · [Install 10x Wiki with your agent](install-with-your-agent.md) · [Every page in one file](llms-full.txt)
