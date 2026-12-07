# Save from a conversation

**Who this is for:** anyone who decided or learned something in a chat and wants it kept.
**Role needed:** Contributor or Admin on the memory bank.

## Before you start
- Your AI app is connected.
- The decision or fact is in this chat. For a document, notes or a transcript, use [Add a source](add-a-source.md) instead.

## Steps
1. Ask: **"Save what we decided about *topic* to *memory bank* in 10x Wiki."**
2. Your AI reads the save procedure, the index and the pages it would change.
3. It shows you:
   - each page it will create or change, with a line on what it will say;
   - any contradiction with an existing page, with three choices: what you said is right, the page is right, or keep both;
   - what it will leave out.
4. Answer each question, then say **yes**.
5. Your AI saves everything as **one change**, with a summary such as "save: Staff shoe rental".

## What you should see
- "Saved as change *id*." with the pages and their new revisions.
- The pages in the web app, and the change in History under your name, marked **AI**.
- New pages cite today's conversation as their source. The page shows it as "Written on *today's date*, in a conversation or the web app".

## Good to know
- A save is all or nothing. If one page has a problem, nothing is saved, and the AI is told what to fix.
- Every save can be undone: [Undo with your AI](undo-with-your-ai.md) or [Undo a change](../web/undo-a-change.md).
- If your AI saves without showing you first, ask it to follow the 10x Wiki save guide.

## If it didn't work
- "Refused (read_only): You can read this memory bank but not change it. Ask its admin to make you a contributor."
- "Refused (stale): Someone changed these pages since you read them…" Your AI should read them again, redo its edit, show you if the meaning changed, and save again.
- "Refused (locked): Someone else is saving to this memory bank right now. Try again in a moment."
- "Refused (bad_format): Nothing was saved. Fix these and save again: …" The AI made a formatting mistake; it should fix it and save again.
- More: [Saving and editing](../troubleshooting/saving-and-editing.md).
