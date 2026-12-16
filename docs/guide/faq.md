# Questions people ask

<a id="is-it-backed-up"></a>
### Is my data backed up?
No, not automatically. Your data is in your company's Cloudflare account. The only copy outside Cloudflare is the zip an install admin makes with [Download everything](export/download-everything.md). Your company keeps it. Once a week is a good habit.

<a id="can-admins-read"></a>
### Can admins read my pages?
Not by default. But an install admin can give themselves a role on any memory bank, including your personal one, and can download everything. Each time is recorded. See [Security and privacy](security-and-privacy.md#admins-and-content).

<a id="bundle-vs-memory-bank"></a>
### What's the difference between a bundle and a memory bank?
None. The app calls them memory banks (or what your install chose). The AI tools and addresses say "bundle".

<a id="which-ai"></a>
### Which AI apps work?
Any app that can add an MCP connector with OAuth sign-in. Only Claude on the web has been checked end to end. See [Connect Claude](connect/claude.md), [Connect ChatGPT](connect/chatgpt.md) and [Connect another AI app](connect/other-mcp-clients.md).

<a id="ai-only-reads"></a>
### Why can my AI only read a memory bank I can change?
When you connected it, you chose what it may change, and that memory bank wasn't ticked. Your AI gives you a link to let it save there. Or open [Connected apps](web/connected-apps.md#change-what-it-may-reach) and press **Change**. You don't need to reconnect.

<a id="what-are-skills"></a>
### What are company skills?
Instructions your company approved for a task, such as a weekly pipeline review, that every member's AI can follow. Contributors of the skills bank propose them, and an admin of the skills bank approves each one before anyone's AI uses it. See [Use a company skill](skills/use-a-company-skill.md) and [Propose a skill](skills/propose-a-skill.md).

<a id="ask-ai-for-help"></a>
### Can my AI help me use 10x Wiki?
Yes. If it's connected, ask it, for example "Using 10x Wiki, how do I invite someone?" It can read this guide's index from your install. See [What to ask your AI](ai/what-to-ask.md).

<a id="ai-mistake"></a>
### My AI saved something wrong. What do I do?
Undo it. From the web: [Undo a change](web/undo-a-change.md). Or ask your AI: [Undo with your AI](ai/undo-with-your-ai.md).

<a id="who-changed"></a>
### How do I see who changed a page?
Open the page's history. See [See history](web/see-history.md).

<a id="invite"></a>
### How do I add a colleague?
An install admin [invites them](members/invite-someone.md). Then a memory bank admin [adds them to a memory bank](members/add-someone-to-a-memory-bank.md).

<a id="cant-see-memory-bank"></a>
### Why can't I see a memory bank my colleague can?
You don't have a role on it. Ask its admin to add you.

<a id="delete-for-good"></a>
### Can I delete something for good?
No. Deleting takes a page out of the memory bank, but history keeps it. See [Removing isn't erasing](security-and-privacy.md#removal-isnt-erasure).

<a id="cost"></a>
### What does it cost?
Cloudflare Workers Paid, from US$5 a month, plus usage. See [What it costs](start-here/what-it-costs.md).

<a id="phone"></a>
### Does it work on my phone?
The web app does. See [Use it on your phone](web/use-it-on-your-phone.md).

<a id="leaving"></a>
### What happens to my pages when someone leaves?
Their pages and changes stay. Their personal memory bank stays, and an install admin can give someone access to it. See [Remove someone from 10x Wiki](members/remove-someone-from-10x-wiki.md).

<a id="scheduled"></a>
### Can my meetings be filed automatically?
Partly. A scheduled task in your AI app can prepare each day's meetings, and your AI saves them after you say yes: see [File meetings on a schedule](meetings/file-meetings-on-a-schedule.md). Filing with no one saying yes, through its own address, is on [Coming later](coming-later.md#scheduled-filing).
