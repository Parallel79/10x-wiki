# Glossary

Short definitions. [Concepts](concepts.md) explains how they fit together.

<a id="10x-wiki"></a>**10x Wiki.** A shared memory for your company, written by people and their AI apps, that runs in your own Cloudflare account.

<a id="access"></a>**Access (Cloudflare Access).** The Cloudflare service that checks who someone is when they sign in: with an emailed code, or with Google if an admin turned it on.

<a id="admin"></a>**Admin.** Either an install admin (manages people, memory banks and the install) or a memory bank's Admin (manages that memory bank's members and sources). They are separate roles.

<a id="agent"></a>**Agent (company agent).** A role from the skills bank, such as a deal desk, that names the skills it uses. Your AI takes it on when you ask. See [Company agents](skills/company-agents.md).

<a id="allow-page"></a>**Allow page.** The page your AI's link opens to let one of your connections save in a memory bank. Nothing changes until you confirm on it.

<a id="allowed-ai-app"></a>**Allowed AI app.** An address install admins let AI apps connect from, such as claude.ai. See [Allow an AI app](members/allow-an-ai-app.md).

<a id="artifacts"></a>**Artifacts.** The Cloudflare storage that holds pages, sources and history.

<a id="audit-log"></a>**Audit log.** The install's record of membership, download, restore and setting changes, reach changes and published skills. Install admins read it.

<a id="brief"></a>**Brief.** What your AI reads at the start of a conversation: your memory banks, your role in each, and what changed lately. No page content.

<a id="bundle"></a>**Bundle.** What the AI tools and addresses call a memory bank. Same thing.

<a id="change"></a>**Change.** One save, undo, deletion or membership change, with who, when and how. Each has an id.

<a id="clone-link"></a>**Clone link.** A ten-minute address that lets git copy one memory bank with its history.

<a id="connection"></a>**Connection.** One AI app signed in as you, with what it may reach. Listed under [Connected apps](web/connected-apps.md).

<a id="connector"></a>**Connector.** How an AI app connects to 10x Wiki. The address ends in `/mcp`.

<a id="connector-label"></a>**Connector label.** The name you give 10x Wiki in your AI app when you add it. 10x Wiki never sees it. See [Naming your wiki](start-here/naming-your-wiki.md).

<a id="contributor"></a>**Contributor.** A memory bank role that can read and change pages.

<a id="description"></a>**Description.** A page's one-line summary, up to 200 characters. Shown in search and the index.

<a id="download-everything"></a>**Download everything.** A zip of every memory bank, made by an install admin. The only copy outside Cloudflare.

<a id="draft"></a>**Draft.** A proposed skill, or a change to one, that no AI uses until an admin of the skills bank publishes it.

<a id="frontmatter"></a>**Frontmatter (details block).** The block at the top of a page file that holds its properties.

<a id="generated"></a>**Generated pages.** `memory/index.md` and `memory/log.md`. 10x Wiki rewrites them after every change. Nobody edits them.

<a id="health-check"></a>**Health check.** A report on one memory bank: broken links, missing sources, duplicates, pages out of date. It changes nothing; your AI fixes what you agree to. See [Check a memory bank](ai/check-a-memory-bank.md). Not the same as Admin → Health, which checks the install.

<a id="history"></a>**History.** The list of changes to a memory bank.

<a id="install"></a>**Install.** One 10x Wiki, at one address, in one Cloudflare account.

<a id="install-name"></a>**Install name.** The name of your install's Worker in Cloudflare. It's the first part of your address, and can't be changed later. See [Naming your wiki](start-here/naming-your-wiki.md).

<a id="mcp"></a>**MCP.** Model Context Protocol, the standard AI apps use to talk to tools like 10x Wiki.

<a id="member"></a>**Member.** Someone invited to the install. Roles: Member or Admin.

<a id="memory-bank"></a>**Memory bank.** A set of pages about one subject, with its own members. Your install may call it something else.

<a id="obsidian-sync"></a>**Obsidian sync.** Keeping an Obsidian vault and a memory bank in step, through a plugin signed in as a device of yours.

<a id="page"></a>**Page.** A Markdown file under `memory/`, with a title, description and sources.

<a id="personal-memory-bank"></a>**Personal memory bank.** Each member's own memory bank. Other members can't see it; it belongs to the company.

<a id="plain-note"></a>**Plain note.** A page with no properties block, usually a note synced from Obsidian. It's read on the web and changed in Obsidian or by your AI.

<a id="publish"></a>**Publish.** An admin of the skills bank approving a draft, so every member's AI can use that skill.

<a id="reach"></a>**Reach.** Which memory banks one connection may read and which it may change. You choose it when you connect, and change it under Connected apps. Never more than your own role.

<a id="repair-sign-in"></a>**Repair sign-in.** Makes the Cloudflare sign-in app again. Members keep their roles.

<a id="restore"></a>**Restore.** Makes a new memory bank from a Download everything zip.

<a id="skill"></a>**Skill.** Company-approved instructions for one task, kept in the skills bank. Your AI follows a skill when the task fits it, but never against what you ask.

<a id="skills-bank"></a>**Skills bank.** The one memory bank that holds the company's skills and agents. Every member reads its published skills.

<a id="source"></a>**Source.** A raw file (notes, a transcript, a document) under `raw/`, that pages are written from. Read-only.

<a id="stale"></a>**Stale save.** A save refused because someone changed the page since you opened it.

<a id="undo"></a>**Undo.** A new change that puts back what a change replaced.

<a id="unreviewed-source"></a>**Unreviewed source.** A source's text as it was filed, which no page has checked. Your AI can search sources, but says when an answer comes from one, cites it, and offers to file it as a page.

<a id="viewer"></a>**Viewer.** A memory bank role that can only read.

<a id="workers-paid"></a>**Workers Paid.** The Cloudflare plan 10x Wiki needs, from US$5 a month.

<a id="zero-trust"></a>**Zero Trust.** The Cloudflare product that includes Access. The Free plan is enough.
