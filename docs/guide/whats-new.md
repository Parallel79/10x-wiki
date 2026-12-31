# Release notes

**Who this is for:** everyone. Each release, newest first: what people and their AI apps see that's new, what to know after you update, and what isn't finished or tested yet.

The version your install runs is at the bottom of every page, here and in the web app.

## 0.6.4 (31 December 2026)

### What's new
- **A page's links can't make it too big to open.** The link addresses on one page now have a limit. Past it, links show as plain text, and a line on the page says so. Few pages come near it. See [Limits](limits.md#pages-and-sources).
- **Neither can its tables.** The table cells on one page have a limit too. Past it, rows show as plain text. See [Limits](limits.md#pages-and-sources).
- **Pages with a lot of bold or italics inside each other open faster.**
- **These release notes are easier to find.** They're the first line of this guide's menu and, except on a phone, a link at the top of each page. From 0.6.3 on, each release also says what to know after you update, its known gaps and how to update.

### After you update
- There's nothing to do. Nobody needs to sign in again, AI apps stay connected, and no stored data changes.
- Ordinary pages look the same. A page past a limit is only shown differently: what's saved doesn't change.

### Known gaps
- The new limits are for reading a page. The editor doesn't have them, so a page with very large tables may still be slow to edit.
- When a table passes the limit, no line on the page says so. The rest of its rows show as one block of text.
- The skills pages new in 0.6.3, bringing a skill back, and pressing **Roll back** or **Retire** twice pass our automated tests. They still haven't all been checked by hand on a live install or a phone.
- Setting up Google sign-in from the guide alone, and turning it off, still haven't been checked by hand.
- **Sign out** relies on something Cloudflare doesn't document, so we check it by hand at every release.
- An install built from GitHub can't yet tell you that a newer version is out. GitHub shows that your fork is behind.
- Don't delete the Worker to reinstall it. That deletes its member list and settings. Your memory banks survive.

### How to update
See [Update 10x Wiki](install/update-10x-wiki.md). An install built from GitHub updates with **Sync fork**.

## 0.6.3 (29 December 2026)

### What's new
- **Sign in with Google,** beside the emailed code, for companies on Google Workspace. An admin turns it on by hand, in Google and Cloudflare. The code always stays on. See [Let people sign in with Google](install/sign-in-with-google.md).
- **Sign out really signs you out.** It also ends the sign-in Cloudflare remembered for up to 24 hours, so the next person on a shared computer can't carry on as you. It signs that browser out of your company's other apps behind the same Cloudflare sign-in too. See [Sign in and out](web/sign-in-and-out.md).
- **Skills is a library.** Each agent shows with the skills it uses, with a search and filters. A skill's page lists its files, its facts and its versions. See [Browse skills](skills/browse-skills.md).
- **Review and Activity** replace the Drafts, History and Health tabs under Skills. Review lists drafts in the order to approve them. Activity has what needs attention, and the history, now newest first. See [Review and publish a skill](skills/review-and-publish-a-skill.md).
- **Bring back a retired skill** from Skills → Activity. **Roll back** and **Retire** pressed twice now act once. See [Roll back or retire a skill](skills/roll-back-or-retire-a-skill.md).

### After you update
- Nobody needs to sign in again, AI apps stay connected, and no stored data changes.
- **Sign out** now also signs that browser out of your company's other apps behind the same Cloudflare sign-in.
- Under **Skills**, the tabs are Library, Review, Activity and Members. Old links to the tabs that moved still work.
- A **Roll back** or **Retire** page left open during the update is refused once, and says why. Open it again.
- Google sign-in is off until an admin sets it up. Once it's on, don't go back to 0.6.2 or older: there, **Repair sign-in** takes it off.

### Known gaps
- The new skills pages, bringing a skill back, and pressing **Roll back** or **Retire** twice pass our automated tests. They haven't all been checked by hand on a live install or a phone.
- Signing in with Google was checked by hand. Setting it up from the guide alone, and turning it off, weren't.
- **Sign out** relies on something Cloudflare doesn't document, so we check it by hand at every release.
- An install built from GitHub can't yet tell you that a newer version is out. GitHub shows that your fork is behind.
- Don't delete the Worker to reinstall it. That deletes its member list and settings. Your memory banks survive.

### How to update
See [Update 10x Wiki](install/update-10x-wiki.md). An install built from GitHub updates with **Sync fork**.

## 0.6.2 (23 December)
- **A catch-up is quicker.** Ask your AI to catch you up and it answers from the brief alone, in one call, without opening pages. To go deeper, ask about a subject or use a company skill. See [Start a conversation](ai/start-a-conversation.md). Apps see the brief's new description after they reconnect.
- **The brief is faster,** and stays fast as memory banks grow. A large new memory bank no longer times out on its first brief, and an index rebuild never undoes a change made while it ran.
- **New folder makes a folder** in the web app, with no page needed. See [Create a page or folder](web/create-a-page-or-folder.md).
- **Naming your wiki.** A new page says how to choose the install's name, your AI app's connector label and memory bank names so "save to X" is never ambiguous. See [Naming your wiki](start-here/naming-your-wiki.md).
- **Connecting an app whose address redirects,** such as Cursor, works: after **Connect** you see a "Connected to" page that takes you back to the app. See [Other MCP clients](connect/other-mcp-clients.md).
- **A skill's review** follows dark mode and colours Markdown. **Restoring a skills bank** counts its skills.
- Nobody needs to sign in again. Each memory bank's search index rebuilds once, by itself, at its first search, health check or brief after the update.

## 0.6.1 (17 December)
- **A Get started path.** A new page, [Get started](get-started.md), takes you from nothing to your AI answering from your memory banks in three steps: install and set up, sign in on the web, connect your AI app. Invited members start at step 2.
- **This guide's menu has four groups:** Get started, Use 10x Wiki, Manage it (admins), and Help and reference. Only the group you're in starts open. Previous and Next links end every page, and the breadcrumb shows the group and section. No page moved address.
- **Wiki links to no page are marked.** In the web app, a `[[link]]` to a page that doesn't exist shows as grey text with a dotted underline and isn't a link. A link by file name finds the page in any folder, as Obsidian does. See [Read a page](web/read-a-page.md).
- Nobody needs to sign in again.

## 0.6.0 (16 December)
- **This guide is in the app.** Every install serves the guide for the version it runs at `/docs/`, open to anyone, with each page as markdown too and the whole guide at `/llms.txt`.
- **Help and Learn more.** **Help** is in the account menu and the footer of every signed-out page. **Learn more** links on about 20 screens and messages open the page about them.
- **Your AI can find this guide.** Ask your AI for help with the app: it calls `get_guide("help")` and gets this guide's index, with this install's links. Apps see the new topic after they reconnect.
- **New pages:** [Start a conversation](ai/start-a-conversation.md), [Sync Obsidian](connect/obsidian.md), [Change what an app may reach](web/change-what-an-app-may-reach.md), [Let an app change a memory bank](web/allow-an-app.md), [File meetings on a schedule](meetings/file-meetings-on-a-schedule.md) and the [Tools reference](ai/tools.md). Screenshots on the pages for the screens that are hard to find.
- **The Allow page** shows its question on one line again.

## 0.5.0 (15 December)
- **Company skills.** An install admin makes one skills bank. Contributors write skills and agents, in the web app or with their AI, and an admin of the skills bank approves each one before anyone's AI uses it. See [Use a company skill](skills/use-a-company-skill.md) and [Make the skills bank](skills/make-the-skills-bank.md).
- **Four new AI tools:** `list_skills`, `get_skill`, `get_agent` and `propose_skill`. Apps see them after they reconnect.
- **Skill packs.** Import a zip of skill folders as drafts for review. See [Import a skill pack](skills/import-a-skill-pack.md).
- **The skills bank's health,** under Skills: unused skills, owners who left, old drafts and overlaps. See [Check the skills bank's health](skills/check-skills-health.md).
- **A memory bank's health** is described in the guide: [Check a memory bank](ai/check-a-memory-bank.md).
- Nobody needs to sign in again.

## 0.4.1 (15 December)
- **Change what an AI app may reach without reconnecting.** Connected apps has a **Change** button for each of your apps. See [Change what an app may reach](web/change-what-an-app-may-reach.md).
- **Allow links.** When an app may only read a memory bank you can change, your AI's refusal links to a page where you let it. See [Let an app change a memory bank](web/allow-an-app.md).
- **A new memory bank** offers to let your AI apps change it.

## 0.4.0 (14 December)
- **Search sources.** When the pages don't answer, your AI can search the sources in raw/ with `search_sources`. Contributors and admins only. An answer from a source says it's unreviewed and offers to file it as a page. See [Ask a question](ai/ask-a-question.md).
- **Most read.** The brief names the pages read most in each memory bank over 30 days, with no one recorded.
- **Why your AI may only read.** Where a connection, not your role, keeps an AI app to reading, `list_bundles` and the brief say so and how to fix it.

## 0.3.1 (14 December)
- A new README, and a security policy: fixes go to the newest release only. See [Update 10x Wiki](install/update-10x-wiki.md#stay-current).
- Nothing else changes.

## 0.3.0 (11 December)
- **The brief.** At the start of a conversation about your work, your AI calls `brief` once: your memory banks, what changed lately and what's read most. See [Start a conversation](ai/start-a-conversation.md).
- **Install from GitHub** is the documented way to install. See [Install from GitHub](install/install-from-github.md).

## Earlier
- **0.2.2 (10 December):** install from GitHub, and the `stable` branch that installs follow.
- **0.2.1 (9 December):** your company's name and logo on the sign-in page. See [Brand the sign-in page](install/brand-the-sign-in-page.md).
- **0.2.0 (9 December):** a memory bank's health check, in the web app and through `health_check`.
