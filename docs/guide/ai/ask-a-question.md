# Ask a question

**Who this is for:** anyone who wants an answer from what the company already knows.
**Role needed:** Viewer, Contributor or Admin on the memory bank.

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

## What you should see
- An answer in plain words, naming each page it used by title and path.
- If pages disagree, it says so and cites both.
- If the memory bank doesn't cover it, it says so (for example "The Leadership memory bank doesn't say"), and suggests what source would answer it.

Your AI follows the **query** procedure from `get_guide`: it reads the index first, reads only the pages it needs, and adds nothing from outside the pages.

## Tools it uses
- `search`: finds pages by words; every word must match; up to 50 results.
- `read`: reads one page or source, with its revision.
- `list_bundles` and `get_guide`.

## If it didn't work
- "Refused (no_access): You don't have access to that memory bank, or it doesn't exist." You have no role on it. Ask its admin.
- "Refused (not_found): There is no page *path* in this memory bank. Read memory/index.md for the list." The AI guessed a path. Ask it to read the index first.
- More: [Reading and access](../troubleshooting/reading-and-access.md).
