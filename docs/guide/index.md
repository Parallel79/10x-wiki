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
| Know what it costs and what you need | [What it costs](start-here/what-it-costs.md), [Before you begin](start-here/before-you-begin.md) |
| Understand the words | [Concepts](concepts.md), [Glossary](glossary.md) |
| Install it, or finish setting it up | [Install from GitHub](install/install-from-github.md), [Install 10x Wiki](install/install-10x-wiki.md), [Set up sign-in](install/set-up-sign-in.md), [Install with your agent](install-with-your-agent.md) (not available yet) |
| Connect your AI app | [Claude](connect/claude.md), [ChatGPT](connect/chatgpt.md), [Other AI apps](connect/other-mcp-clients.md) |
| Use the web app | [Find your way around](web/find-your-way-around.md) |
| Ask your AI to read or save | [What to ask your AI](ai/what-to-ask.md) |
| Add people, give roles | [Invite someone](members/invite-someone.md), [Change a role](members/change-a-role.md) |
| File a meeting | [File a meeting](meetings/file-a-meeting.md) |
| Share how your company does things with everyone's AI | [Use a company skill](skills/use-a-company-skill.md), [Make the skills bank](skills/make-the-skills-bank.md), [Write a skill](skills/write-a-skill-in-the-web.md) |
| Keep your own copy | [Download everything](export/download-everything.md) |
| Fix a message you got | [Troubleshooting](troubleshooting/index.md) |
| Know who can see what | [Security and privacy](security-and-privacy.md) |
| Know the limits | [Limits](limits.md), [FAQ](faq.md) |

## All pages

**Start here:** [What it costs](start-here/what-it-costs.md) · [Before you begin](start-here/before-you-begin.md) · [Concepts](concepts.md)

**Install and set up (install admins):** [Install from GitHub](install/install-from-github.md) · [Install 10x Wiki](install/install-10x-wiki.md) · [Set up sign-in](install/set-up-sign-in.md) · [Invite your first members](install/invite-your-first-members.md) · [Check health](install/check-health.md) · [Repair sign-in](install/repair-sign-in.md) · [Brand the sign-in page](install/brand-the-sign-in-page.md) · [Update 10x Wiki](install/update-10x-wiki.md) · [Name your memory banks](install/name-your-memory-banks.md)

**Connect your AI:** [Claude](connect/claude.md) · [ChatGPT](connect/chatgpt.md) · [Other AI apps](connect/other-mcp-clients.md) · [Reconnect](connect/reconnect.md) · [Connected apps](web/connected-apps.md)

**Use the web app:** [Sign in and out](web/sign-in-and-out.md) · [Find your way around](web/find-your-way-around.md) · [Browse](web/browse.md) · [Search](web/search.md) · [Read a page](web/read-a-page.md) · [Edit a page](web/edit-a-page.md) · [Create a page or folder](web/create-a-page-or-folder.md) · [Delete a page](web/delete-a-page.md) · [See history](web/see-history.md) · [Undo a change](web/undo-a-change.md) · [Remove a source](web/remove-a-source.md) · [Use it on your phone](web/use-it-on-your-phone.md) · [Keyboard shortcuts](web/keyboard-shortcuts.md)

**Use it from your AI:** [What to ask](ai/what-to-ask.md) · [Check the connection](ai/check-the-connection.md) · [Find your memory banks](ai/find-your-memory-banks.md) · [Ask a question](ai/ask-a-question.md) · [Save from a conversation](ai/save-from-a-conversation.md) · [Add a source](ai/add-a-source.md) · [See what changed](ai/see-what-changed.md) · [Undo with your AI](ai/undo-with-your-ai.md) · [Check a memory bank](ai/check-a-memory-bank.md)

**Memory banks and members:** [Create a memory bank](members/create-a-memory-bank.md) · [Invite someone](members/invite-someone.md) · [Add someone to a memory bank](members/add-someone-to-a-memory-bank.md) · [Change a role](members/change-a-role.md) · [Remove someone from a memory bank](members/remove-someone-from-a-memory-bank.md) · [Remove someone from 10x Wiki](members/remove-someone-from-10x-wiki.md) · [Personal memory banks](members/personal-memory-banks.md) · [Read the audit log](members/read-the-audit-log.md) · [Allow an AI app](members/allow-an-ai-app.md)

**Meetings:** [File a meeting](meetings/file-a-meeting.md)

**Company skills:** [Use a company skill](skills/use-a-company-skill.md) · [Propose a skill with your AI](skills/propose-a-skill.md) · [Make the skills bank](skills/make-the-skills-bank.md) · [Browse the company's skills](skills/browse-skills.md) · [Write a skill in the web app](skills/write-a-skill-in-the-web.md) · [Review and publish a skill](skills/review-and-publish-a-skill.md) · [Roll back or retire a skill](skills/roll-back-or-retire-a-skill.md) · [Company agents](skills/company-agents.md) · [Import a skill pack](skills/import-a-skill-pack.md) · [Check the skills bank's health](skills/check-skills-health.md)

**Download and restore:** [Download everything](export/download-everything.md) · [Clone a memory bank](export/clone-a-memory-bank.md) · [Restore a memory bank](export/restore-a-memory-bank.md)

**Troubleshooting:** [All messages](troubleshooting/index.md)

**Reference:** [Security and privacy](security-and-privacy.md) · [Limits](limits.md) · [FAQ](faq.md) · [Glossary](glossary.md) · [Coming later](coming-later.md)

**For AI agents:** [How to guide a person](for-agents.md) · [Install 10x Wiki with your agent](install-with-your-agent.md) · [llms.txt](llms.txt)
