# Troubleshooting: saving and editing

Messages from the web app's save bar, its forms, and your AI's `save`. Whenever a save is refused, **nothing was saved, and in the web app your text is kept**.

## The save bar (web app)

<a id="stale"></a>
### "Not saved. *Who* changed this page at *time*."
Also: "Not saved. Someone changed this page while you were editing." (without JavaScript), and from an AI, "Refused (stale): Someone changed these pages since you read them (*pages*). Read them again, redo your edit on the new text, and save again. Nothing was saved."
- **Why:** someone else, or an AI, saved the page after you opened it.
- **Fix (web):**
  1. Read their version in the right panel ("Their version" on a phone).
  2. Copy anything you want from theirs into yours.
  3. Press **Save over theirs**, or **Discard mine**.
  Saving over theirs keeps their version in history.
- **Fix (AI):** the AI reads the page again, redoes the edit, shows you if the meaning changed, and saves again.

<a id="locked"></a>
### "Not saved. Someone else is saving to this memory bank right now."
Also: "Someone else is saving to this memory bank right now. Try again in a moment." (`locked`)
- **Why:** saves to one memory bank happen one at a time.
- **Fix:** press **Try again** in a moment.

<a id="unavailable"></a>
### "Not saved. Storage isn't answering right now."
Also: "Storage is not answering right now. Nothing was saved. Try again in a minute." (`unavailable`)
- **Fix:** press **Try again** in a minute. If it lasts, an install admin checks [Health](../install/check-health.md).

<a id="signed-out"></a>
### "Not saved. You've been signed out."
- **Fix:**
  1. Press **Sign in**. It opens in a new tab.
  2. Sign in there.
  3. Come back to this tab and press **Try again**.

<a id="readonly"></a>
### "Not saved. You can't change pages in *memory bank* any more."
- **Why:** your role was changed to Viewer, or you were removed from the memory bank, while you edited.
- **Fix:** press **Copy my text** ("Your text is on the clipboard, as Markdown.") and keep it somewhere. Ask the memory bank's admin for your role back.

<a id="deleted"></a>
### "Not saved. This page was deleted while you were editing."
- **Fix:** press **Copy my text**. Then make a new page with it, or bring the page back with Undo in History.

### "Not saved. The form expired, or something went wrong."
- **Fix:** press **Try again**.

### "Not saved. The connection dropped."
- **Fix:** press **Try again** when you're back online.

### "The page text didn't arrive."
- **Why:** "The editor needs JavaScript."
- **Fix:** reload the page and try again, with JavaScript on.

### "Couldn't reach the clipboard. Copy it from the address bar instead."
- **Where:** after **Copy link**. Select the address in your browser's address bar and copy it.

## Page rules (web app and AI)
These start "Nothing was saved. Fix these and save again:", followed by a list. In the web app they're about the title or description. From an AI, they mean the AI made a mistake, and should fix it and save again.

| Message | What to fix |
|---|---|
| "*path*: "title" is missing or empty." (or "type", "description") | Fill it in. |
| "*path*: "description" is over 200 characters." | Shorten the description to 200 characters. |
| "*path*: "sources" needs at least one entry." | (AI) cite at least one source. |
| "*path*: source "…" must be a raw/ path, a memory/ page or session:YYYY-MM-DD." | (AI) fix the source. |
| "*path*: "…" is generated and can't be a source." | (AI) cite a real page, not the index or log. |
| "*path*: "origin" must be sync, save or query." | (AI) fix the origin. |
| "*path*: a filed answer (origin: query) may cite only memory/ pages." | (AI) cite pages only. |
| "*path*: "generated" needs by (/sync, /save or /health-check) and at (YYYY-MM-DD)." | (AI) fix it. |
| "*path*: "aliases" must be a list of text." | (AI) fix it. |
| "*path*: too large (*n* KB)." | A page is at most 256 KB, a source 5 MB. Split it, or file a summary with a link. |
| "A save may hold at most 100 pages." | Save in smaller parts. |
| "The save is too large in total (*n* MB)." | At most 20 MB per save. Save in smaller parts. |
| "*path* is generated after every change. Don't write it." | (AI) never write `memory/index.md` or `memory/log.md`. |
| "Pages go under memory/ and sources under raw/." | (AI) fix the path. |

## Creating, deleting, sources

### "There's already a page called *file* in this memory bank. Choose another file name."
- **Fix:** change **File name**. Your text is kept.

### "Not created." / "Not created. Someone else is saving to this memory bank right now."
- **Fix:** your text is below. Try again in a moment.

### "Not deleted. The page changed after you opened Delete."
- **Fix:** look at the page again, then delete it if you still want to.

### "This page has no details block (frontmatter), so it can't be edited here. Ask your AI to fix the page first."
Also, in the editor: "This page can't be opened in the editor. Change it from your AI."
- **Fix:** ask your AI to add the page's properties, then edit it here.

### "Only wiki pages under memory/ can be edited here. The index and log are generated, and sources in raw/ are read-only."
### "Only wiki pages under memory/ can be deleted. Sources are removed by a memory bank admin."
### "Only a source in raw/ can be removed this way. Pages are deleted with save."
- **Why:** each kind of file has its own way to change it. See [Concepts](../concepts.md).

<a id="duplicate-source"></a>
### "This source is already filed in this memory bank, by change *id* on *date* ("*summary*"). Undo that change first to file it again."
- **Why:** each source (a meeting, a document) can be filed once per memory bank.
- **Fix:** if it was filed wrongly, undo that change, then file it again. Otherwise nothing is needed.

### "Nothing was saved. *path* is already filed with different content, and sources in raw/ are read-only. File the new version under a new name."
- **Fix:** (AI) file the new version as a new source with a new name.

### "Nothing was saved: those sources are already filed and the save has no pages. Add the pages to file from them."
- **Fix:** (AI) include the pages in the same save.
