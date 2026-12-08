# Clone a memory bank with its history

**Who this is for:** install admins, or someone technical they work with, who need a memory bank with every change ever made to it.
**Role needed:** install admin. The person running the command needs `git` on their computer.

"For someone comfortable with git: a command that copies one memory bank with every change ever made to it. It is read-only, works for 10 minutes, and is shown once. Each one is recorded in the audit log."

## Before you start
- A computer with `git` and a terminal.
- Download everything covers most needs. Use this only when you need the history.

## Steps
1. Open the account menu → **Admin** → **Download**.
2. Under **Clone a memory bank with its history**, choose the **Memory bank**.
3. Press **Get a clone link**. The page "Clone link for *name*" shows a command, once.
4. Copy the whole command, and run it in a terminal on the computer where the copy should go. Don't paste it into a chat or an email: it holds a key that reads this memory bank for 10 minutes.
5. When it finishes, leave the page.

## What you should see
- A new folder holding the memory bank's files, with its full history (`git log` lists every change).
- The audit log records "*you* got a clone link for *name*".

## Good to know
- The key only reads. It can't change anything.
- It works for 10 minutes. If you lose the command, or it runs out, make another.
- The key isn't stored in the copy's settings.
- The clone gives you no role on the memory bank in the web app.

## If it didn't work
- "No clone link was made." followed by the reason. See [Download and restore](../troubleshooting/download-and-restore.md).
