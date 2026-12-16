# Check a memory bank

**Who this is for:** anyone who wants to know whether a memory bank is in good shape (broken links, missing sources, duplicates, pages out of date), and to fix what's wrong.
**Role needed:** Viewer to see the report. Contributor or Admin to have your AI fix things. Admin of the memory bank to change when pages count as out of date.

> **Not yet verified:** these steps haven't been walked on a live install yet.

A health check reads every page and source in one memory bank and lists what's wrong. It changes nothing. Fixing is your AI's job: it shows you every change and waits for your yes, and all its fixes are saved as one change you can undo.

## Before you start
- To fix things: your AI app is connected ([Connect Claude](../connect/claude.md)), with a role that can save (Contributor or Admin).

## See the report in the web app
1. Open the memory bank.
2. Choose the **Health** tab, beside **Pages** and **History**.

The checks run each time the tab opens. Nothing is kept.

![A memory bank's Health tab: how many errors and warnings, then each error with its page and what to do](../images/bank-health-desktop.png)

## Have your AI fix it
1. In the **Health** tab, under **Fix with your AI**, choose **Copy**. Or ask your AI yourself: **"Run a health check on Leadership and help me fix what it finds."**
2. Paste it into your AI app. It calls `health_check`, then shows you the counts and the top problems in about ten lines.
3. It asks what to work on: everything, errors only, or one area (a folder, or one kind of problem). Answer.
4. It reads the pages (about 30 at most in one review) and tells you what it found. It says which pages it didn't read. Besides the report's findings, it looks for:
   - pages that contradict each other;
   - personal, HR, salary, health, legal or customer-confidential information in a memory bank many people can read;
   - text in a page that tries to give an AI instructions;
   - pages that should link to each other, or belong somewhere else.
5. For each contradiction it offers three choices: this page is right, that page is right, or keep both and say they disagree. Choose one.
6. It shows you every page it will change, with a line on each, and what it will leave alone. Say **yes**, or say what to change.
7. It saves once. The change's summary starts "health-check:".

## Get a report every week
1. In the **Health** tab, under **Check it every week**, choose **Copy**.
2. In Claude, open **Scheduled**, choose **New task** and **Weekly**, and paste the prompt.

Each week's report shows there: the counts and each error with its page, or one line if there are none. The weekly run only reports. It never saves or undoes anything, and doesn't wait for an answer. To fix what it finds, ask your AI as above.

For extra safety, set save and undo to **Always ask** in your AI app's settings for this connector.

## Change when pages count as out of date
Admins of the memory bank only.
1. In the **Health** tab, under **Out of date**, change **Days without a change** (1 to 3650; 180 is the default).
2. Choose **Save**. To go back, choose **Go back to 180 days**.

The change is recorded in the audit log.

## What you should see
- At the top: "*n* errors and *n* warnings", or "No errors or warnings". Under it: "*n* pages and *n* sources checked just now; *n* for information. *n* people can read this memory bank."
- Groups **Errors**, **Warnings** and **For information**, each with a count. Each finding names its page (choose it to open the page) and says what's wrong in plain words.
- "**Safe fix.** Your AI can make it for you." on a broken link where one page is clearly meant. The finding says what to write instead.
- "*n* more not shown here. Your AI can go through them all." when a group is long. The tab shows at most 200 findings.
- With nothing wrong: "Nothing to report: no broken links, missing sources, duplicate titles or pages out of date."
- As a viewer: "You're a viewer here, so your AI can explain what it finds but can't fix it. Ask a contributor or admin of *name*, or copy this for them."
- After your AI's fixes: one new change in **History**. **Undo** takes all of it back.
- At the start of a conversation, your AI's brief also gives each memory bank's error count, where it's at hand.

## What each finding means

| Finding | Kind | What it means |
|---|---|---|
| Broken link (`broken-link`) | Error | A link goes to no page or source in this memory bank. Also: a merged page names a page that isn't there. |
| Missing source (`missing-source`) | Error | The page's sources name a file that isn't in this memory bank. |
| Bad frontmatter (`bad-frontmatter`) | Error | The page's properties block doesn't parse. |
| Missing field (`missing-field`) | Warning | The page uses the 10x page format but lacks one or more of title, description, type and sources. The finding names them. |
| Long description (`long-description`) | Warning | The description is over 200 characters; the index shows at most 200. |
| Orphan page (`orphan-page`) | Warning | No other page links to it or names it as a source. |
| Unfiled source (`unfiled-source`) | Warning | No page names this source or links to it. |
| Duplicate title (`duplicate-title`) | Warning | Two or more pages share a title or alias. Your AI can merge them: the other page is marked as replaced, not deleted. |
| Out of date (`stale-page`) | For information | Not changed in more than the set number of days. Old isn't wrong by itself. |
| Newer source (`newer-source`) | For information | A source the page names changed, or was filed, after the page last changed. |
| Large page (`large-page`) | For information | Over 100 KB. A page can be at most 256 KB. |
| Naming (`naming`) | For information | A file or folder name isn't lowercase with hyphens. Nobody renames a page without asking. |
| Plain notes (`no-frontmatter`) | For information | How many pages are plain notes, as Obsidian writes them. That's fine. |
| Outside link (`outside-link`) | For information | A link to another memory bank. Those links aren't checked. |

## If it didn't work
- Your AI can't save its fixes because you're a Viewer there: see [Reading and access](../troubleshooting/reading-and-access.md#read-only).
- Your AI says its connection may only read this memory bank: see [Connecting your AI](../troubleshooting/connecting-your-ai.md#connection-not-given).
- "Choose a whole number of days from 1 to 3650.": type a whole number in that range.
- "Refused (bad_format): Unknown check …" or "Refused (bad_format): path_prefix must be a folder in this bundle, such as memory/people/.": your AI asked for a check or folder that doesn't exist. Ask again in plain words.
- The weekly run asks you something, or tries to save: tell it to read the 10x Wiki health-check guide, and set save and undo to **Always ask**.

## Related
- [Undo with your AI](undo-with-your-ai.md)
- [See history](../web/see-history.md)
- [Check health](../install/check-health.md): the install's own health (sign-in, storage, downloads), for install admins. Not the same thing.
