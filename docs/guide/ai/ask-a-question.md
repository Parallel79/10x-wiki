# Ask a question

**Who this is for:** anyone who wants an answer from what the company already knows.
**Role needed:** Viewer, Contributor or Admin on the memory bank. Searching its sources too needs Contributor or Admin.

## Before you start
- Your AI app is connected.
- Know which memory bank should have the answer, if you can.

## Steps
1. Ask your question, naming 10x Wiki and the memory bank. Examples:
   - "Using 10x Wiki, what did we decide about pilot pricing? Look in Leadership."
   - "Search 10x Wiki for anything about the Atlas launch."
   - "Read the onboarding page in Leadership and give me the steps."
2. Read the answer and the pages it cites.
3. If the answer drew on two or more pages, your AI asks whether to file the answer as a page. Say yes only if it's worth keeping (that needs Contributor).
4. If the answer came from a source rather than a page, your AI asks: "Do you want me to file this as a page?" Say yes if it's right and worth keeping. Check it against the source first: nobody has reviewed sources.

## What you should see
- An answer in plain words, naming each page it used by title and path.
- If pages disagree, it says so and cites both.
- If no page answers it but a source does, the answer says so, for example: "No page says this yet. From an unreviewed source, raw/2026-12-03-pricing-call.md in Sales: …". It names the source's raw/ path, and offers to file the answer as a page.
- If a page and a source disagree, it gives the page's answer, says the source differs, and cites both.
- If neither the pages nor the sources cover it, it says so (for example "The Leadership memory bank doesn't say"), and suggests what source would answer it.
- As a Viewer, your AI can't search the memory bank's sources. It says so, for example "its sources weren't searched: that needs a contributor". It can still read a source you name by its path.

Your AI follows the **query** procedure from `get_guide`. It works in this order:
1. It reads the index first.
2. It reads only the pages it needs.
3. Only when the pages don't answer, it searches the sources (the transcripts, notes and documents in raw/ that pages were written from).
4. It adds nothing from outside the pages and sources.

A source is what was filed, not what was agreed. That's why an answer from one is labelled unreviewed.

## Tools it uses
- `search`: finds pages by words; every word must match; up to 50 results.
- `read`: reads one page or source, with its revision.
- `search_sources`: searches the text of sources in raw/, for when the pages don't answer. It returns short passages, never whole files: 10 results unless the AI asks for up to 20, at most 3 from one source. Contributor or Admin only.
- `list_bundles` and `get_guide`.

## If it didn't work
- "Refused (no_access): You don't have access to that memory bank, or it doesn't exist." You have no role on it. Ask its admin.
- "Refused (not_found): There is no page *path* in this memory bank. Read memory/index.md for the list." The AI guessed a path. Ask it to read the index first.
- "Refused (no_access): Searching this memory bank's sources needs a contributor or admin role. Its pages can still be read." You're a Viewer there. The answer can only come from its pages. Ask its admin if you need more.
- "*n* sources in … aren't searchable yet." A big sync or a restore is still being caught up. Ask again in a minute.
- More: [Reading and access](../troubleshooting/reading-and-access.md).
