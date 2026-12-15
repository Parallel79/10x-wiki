# Glossary

Short definitions. [Concepts](concepts.md) explains how they fit together.

<a id="10x-wiki"></a>**10x Wiki.** A shared memory for your company, written by people and their AI apps, that runs in your own Cloudflare account.

<a id="access"></a>**Access (Cloudflare Access).** The Cloudflare service that emails sign-in codes.

<a id="admin"></a>**Admin.** Either an install admin (manages people, memory banks and the install) or a memory bank's Admin (manages that memory bank's members and sources). They are separate roles.

<a id="artifacts"></a>**Artifacts.** The Cloudflare storage that holds pages, sources and history.

<a id="audit-log"></a>**Audit log.** The install's record of membership, download, restore and setting changes. Install admins read it.

<a id="bundle"></a>**Bundle.** What the AI tools and addresses call a memory bank. Same thing.

<a id="change"></a>**Change.** One save, undo, deletion or membership change, with who, when and how. Each has an id.

<a id="clone-link"></a>**Clone link.** A ten-minute address that lets git copy one memory bank with its history.

<a id="connector"></a>**Connector.** How an AI app connects to 10x Wiki. The address ends in `/mcp`.

<a id="contributor"></a>**Contributor.** A memory bank role that can read and change pages.

<a id="description"></a>**Description.** A page's one-line summary, up to 200 characters. Shown in search and the index.

<a id="download-everything"></a>**Download everything.** A zip of every memory bank, made by an install admin. The only copy outside Cloudflare.

<a id="frontmatter"></a>**Frontmatter (details block).** The block at the top of a page file that holds its properties.

<a id="generated"></a>**Generated pages.** `memory/index.md` and `memory/log.md`. 10x Wiki rewrites them after every change. Nobody edits them.

<a id="health-check"></a>**Health check.** A report on one memory bank: broken links, missing sources, duplicates, pages out of date. It changes nothing; your AI fixes what you agree to. See [Check a memory bank](ai/check-a-memory-bank.md). Not the same as Admin → Health, which checks the install.

<a id="history"></a>**History.** The list of changes to a memory bank.

<a id="install"></a>**Install.** One 10x Wiki, at one address, in one Cloudflare account.

<a id="mcp"></a>**MCP.** Model Context Protocol, the standard AI apps use to talk to tools like 10x Wiki.

<a id="member"></a>**Member.** Someone invited to the install. Roles: Member or Admin.

<a id="memory-bank"></a>**Memory bank.** A set of pages about one subject, with its own members. Your install may call it something else.

<a id="page"></a>**Page.** A Markdown file under `memory/`, with a title, description and sources.

<a id="personal-memory-bank"></a>**Personal memory bank.** Each member's own memory bank. Other members can't see it; it belongs to the company.

<a id="repair-sign-in"></a>**Repair sign-in.** Makes the Cloudflare sign-in app again. Members keep their roles.

<a id="restore"></a>**Restore.** Makes a new memory bank from a Download everything zip.

<a id="source"></a>**Source.** A raw file (notes, a transcript, a document) under `raw/`, that pages are written from. Read-only.

<a id="stale"></a>**Stale save.** A save refused because someone changed the page since you opened it.

<a id="undo"></a>**Undo.** A new change that puts back what a change replaced.

<a id="viewer"></a>**Viewer.** A memory bank role that can only read.

<a id="workers-paid"></a>**Workers Paid.** The Cloudflare plan 10x Wiki needs, from US$5 a month.

<a id="zero-trust"></a>**Zero Trust.** The Cloudflare product that includes Access. The Free plan is enough.
