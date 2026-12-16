# Download everything

**Who this is for:** install admins keeping the company's own copy of 10x Wiki.
**Role needed:** install admin.

> **This is your company's only copy outside Cloudflare.** Nothing downloads or copies your data automatically. Your company owns this download and is responsible for making it and keeping it safe. An automatic nightly copy is planned ([Coming later](../coming-later.md)), not built.

## How often
- **At least once a week.** Health says "Once a week is a good habit." If nobody has downloaded for 7 days, install admins see a reminder on the home page, and **Health → Last download** says **Needs attention**.
- Also before any big change: before restoring, before an update, or before removing many people.

## Before you start
- Somewhere safe to keep the zip, outside Cloudflare: a company drive with restricted access, for example. **It holds everyone's notes, personal memory banks included.** Treat it as confidential.

## Steps
1. Open the account menu → **Admin** → **Download**.
2. Under **Download everything**, read the notes, and the last download's date and who made it.
3. Press **Download everything (zip)**.
4. Wait for your browser to finish downloading. Don't close the tab until it's done.
5. Move the zip to your safe place.

![Admin → Download: what the zip holds, the notes about personal memory banks and backups, and Download everything (zip)](../images/admin-download-desktop.png)

## What you should see
- A zip file. Inside:
  - `README.txt`;
  - `manifest.json`: each memory bank's name, description, owner and members with roles;
  - `bundles/`: one folder per memory bank, with its pages, sources, index and log, exactly as stored;
  - the company's skills bank, if there is one, in `bundles/` too: its published skills in `skills/` and open drafts in `drafts/`;
  - `audit-log.json`: the install's audit log.
- **Download** now shows this as the last download, and **Health → Last download** says Working.
- The audit log records "*you* downloaded everything, personal memory banks included".

## Good to know
- The zip holds each memory bank as it is now, not its history. For history, see [Clone a memory bank](clone-a-memory-bank.md).
- Downloading gives you no role on any memory bank.
- A download that stops part-way is recorded as "Didn't finish" and doesn't count as the last download. Start it again.

## If it didn't work
- "The audit log isn't answering, so nothing was downloaded. Try again in a minute."
- More: [Download and restore](../troubleshooting/download-and-restore.md).
