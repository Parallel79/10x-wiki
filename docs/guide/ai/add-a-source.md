# Add a source (notes, a transcript, a document)

**Who this is for:** anyone with notes, a transcript, a recording's text or a document whose content should be in the wiki.
**Role needed:** Contributor or Admin on the memory bank.

Adding a source is called a **sync**. Your AI keeps the source's text as it arrived (in raw/), and writes or updates pages from it, in one change.

## Before you start
- Your AI app is connected.
- The source: paste it, attach it, or point your AI to it. 10x Wiki never reads Google Drive itself, but your AI app can read a Drive file through its own Drive connection.
- A source can be at most **5 MB** of text. For longer originals, file a text copy or a summary with a link.

## Steps
1. Ask: **"File these notes from the pricing call in Leadership."** Give or attach the source.
2. Your AI reads the sync procedure, and gives the source an id so it's never filed twice. For example `doc:<file id>` for a document, or `meeting:<event id>:<start time>` for a meeting.
3. It shows you the pages it will create or change, any contradictions, and what it will leave out.
4. Answer its questions, then say **yes**.
5. It saves the source and every page as one change, with a summary such as "sync: Pricing call, 3 December".

## What you should see
- "Saved as change *id*."
- A new file under raw/, such as `raw/2026-12-03-pricing-call.md`, and the pages it touched.
- Those pages list the source under **Sources**. In the web app, it opens read-only.

## Good to know
- Sources are read-only after filing. Nobody edits them, not even your AI.
- Filing the same source again is refused, naming the change that filed it. To file it again, undo that change first.
- To remove a source filed by mistake, a memory bank admin uses [Remove a source](../web/remove-a-source.md).
- For meetings, see [File a meeting](../meetings/file-a-meeting.md).

## If it didn't work
- "Refused (duplicate_source): This source is already filed in this memory bank, by change *id* on *date* ("*summary*"). Undo that change first to file it again."
- "…*path* is already filed with different content, and sources in raw/ are read-only. File the new version under a new name."
- "*path*: too large (*n* KB)." The limit is 5 MB for a source and 256 KB for a page.
- More: [Saving and editing](../troubleshooting/saving-and-editing.md).
