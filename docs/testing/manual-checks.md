# Manual checks to do

Checks the automated tests can't do for you: they need the live install, a real AI app, or your judgement. Tick each box as you go, and write anything odd under **Notes** at the end. When a check fails, tell Claude which number failed and what you saw.

**Live install:** yours (its address isn't kept in this public repo), version `a220c40b` (Obsidian sync stage O1, deployed 8 December 2026, on top of stage O0 and security fixes phases 1 to 3). Stages O2 to O6 are plugin-only: the live install needs no new deploy for them.

**You'll need:**
- **Claude on the web,** with the 10x Wiki connector.
- **A second email you own,** for the checks marked *(second email)*. Invite it as a plain member first: Admin → People.
- **The test Cloudflare account,** for the checks marked *(test account)*. Never your live account for those.

---

## 1. Security fixes, phase 3 (D89)

### Signing in again
- [ ] **1.1** Open the web app. You're sent to sign in, because every sign-in from before the deploy ended. Sign in once and you stay signed in.
- [ ] **1.2** In Claude, the 10x Wiki tools fail until you reconnect. Reconnect from Claude's **Plugins** → **Your plugins**.

### Connecting Claude (consent and reach)
- [ ] **1.3** The first 10x Wiki page reads "Connect **claude.ai** to your 10x Wiki?" (or claude.com). It also says "It calls itself … Any app can choose that name, so it proves nothing." It doesn't promise a one-time code.
- [ ] **1.4** After the email code, a page asks "What may **claude.ai** reach?":
  - under **It may read**, "Every memory bank you can read" is chosen;
  - under **It may change**, only your personal memory bank is ticked;
  - only memory banks where you're a contributor or admin are offered.
- [ ] **1.5** Press **Connect**. You return to Claude, and "Using 10x Wiki, who am I signed in as?" answers with your email.
- [ ] **1.6** Ask Claude to save a short note to a **shared** memory bank you didn't tick. It's refused with "This connection can read this memory bank but not change it", and it doesn't save anywhere else instead.
- [ ] **1.7** Ask Claude to save the same note to your personal memory bank. It saves.
- [ ] **1.8** Reconnect Claude, choose **Only these**, and tick just one memory bank. Ask Claude about something that lives only in another bank: it can't see that bank, and the refusal ends "…or this connection wasn't given it."
- [ ] **1.9** Ask Claude to read a page. Its answer treats the page as information. The text Claude received is wrapped in `<page … trust="untrusted">`; you can see it if Claude shows the tool result.

### Connected apps
- [ ] **1.10** Account menu → **Connected apps**:
  - under **AI apps**, Claude shows its address in bold, "calls itself …", the dates, and what it may read and change, by memory bank name;
  - under **Signed in to the web app**, this browser is listed.
- [ ] **1.11** The page reads well on your phone, too.
- [ ] **1.12** Press **Disconnect** next to Claude. "Disconnected." shows, and Claude's next 10x Wiki call fails. Reconnect Claude afterwards.
- [ ] **1.13** Sign in on a second browser or your phone. Then press **Sign out everywhere** on the first one:
  - you end on **You're signed out**;
  - the other browser is signed out on its next page;
  - Claude's tools fail.

  Reconnect Claude afterwards.

### Which apps may connect
- [ ] **1.14** Admin → **Settings** → **AI apps that may connect** lists `claude.ai`, `claude.com` and `chatgpt.com`.
- [ ] **1.15** Type `https://example.com/x` and press **Allow**. It's refused with "Give a host name only…".
- [ ] **1.16** Add `example.com`, then remove it. Admin → **Audit log** shows "… let AI apps at example.com connect" and "… stopped AI apps at example.com connecting".
- [ ] **1.17** *(optional)* Connect Claude Code to the `/mcp` address before allowing `localhost`. You see "This app can't connect to this 10x Wiki", naming `localhost`, before any sign-in. Add `localhost` and it connects. Remove `localhost` again if you don't want it.

### Removal and sessions *(second email)*
- [ ] **1.18** Connect Claude, or sign in to the web app, as the second email. As yourself, open Admin → People → **Apps** next to them. You see their connections.
- [ ] **1.19** Press **Sign out everywhere** there. "… is signed out everywhere." shows, and their sessions end. They're still a member.
- [ ] **1.20** Remove them from 10x Wiki, then invite them again. Their old sign-ins and connections don't come back: they have to sign in again.

---

## 2. Security fixes, phase 2 (D87, D88)

- [ ] **2.1** **Leaver's personal bank** *(second email)*:
  - before removing them in 1.20, have them save a note to their personal memory bank;
  - after the re-invite, their new personal memory bank is empty;
  - Admin → Memory banks marks the old one "Personal · left".
- [ ] **2.2** **Undoing a source removal:**
  - as a bundle admin, remove a source in the web app;
  - as a contributor *(second email)*, the history shows no Undo on that removal;
  - asking Claude to undo it is refused with "That change removed a source. Only a memory bank admin can put it back, in the web app…".
- [ ] **2.3** **Hidden characters:** ask Claude to save a page whose title contains a zero-width space. It's refused with a plain reason, and Claude rewrites it.
- [ ] **2.4** **Hidden notes:** edit a page in the web app and add a line `<!-- note -->`. Viewing the page shows a "Hidden note in this page" block.
- [ ] **2.5** **`mailto:` links:** a page with `[mail](mailto:a@b.c?body=x)` shows that link as text, not a link.
- [ ] **2.6** **Remote images:** asking Claude to save a page with `![x](https://example.com/a.png)` is refused.
- [ ] **2.7** Admin → **Health** includes a **File names** check, and it passes.

---

## 3. Security fixes, phase 1 (D85, D86)

- [ ] **3.1** **History after the rebuild:** open a memory bank's History. All older changes are still listed with the right chips, and Undo shows on ordinary saves. Each change index rebuilt itself once after the deploy.
- [ ] **3.2** **Search after the rebuild:** search finds pages saved before the deploy. The search index rebuilt itself once, so the first search per bank may be slow.
- [ ] **3.3** **Forged summaries:** asking Claude to save with a summary starting `members:` is refused.
- [ ] **3.4** **Big pages:** ask Claude to save a long page, about 200 KB. It saves within a few seconds and is searchable straight away. This is the deployed-Worker timing check for F1.
- [ ] **3.5** **Clone link:** Admin → **Download** → **Get a clone link**. The page says it works for 10 minutes.
- [ ] **3.6** *(test account, with Claude)* **F14 live check:** make a clone token for memory bank A, and run `git ls-remote` with it against memory bank B's remote. It must be refused. If it isn't, stop: that's a High finding.

---

## 4. Still waiting from earlier work

These have their own write-ups. They're listed here so nothing is forgotten.

- [ ] **4.1** **Web app layout, stages 1 to 3, the New memory bank link, and the word for bundles (D72 to D75):** the live review was never done. Browse, edit in place, use the right panel and keyboard shortcuts, and change the word in Admin → Settings.
- [ ] **4.2** **S8 timed install and update:** follow `docs/archive/s8-self-test.md`. It needs a Cloudflare token you approve.
- [ ] **4.3** *(test account)* **Agent-led install (`npx 10x-wiki`):** follow `docs/testing/agent-install.md`, on the separate account only.
- [ ] **4.4** **Decision still open:** D-H (the 4 MiB limit on `/mcp`), in `docs/archive/FIX-PLAN.md` section 2.

## 5. Obsidian sync, stage O0 (D90 to D94)

Deployed 8 December 2026 (`dfb6be9b`, commit `04c6a8a`). Device sign-in can only be checked live once the plugin exists (stage O1).

### Plain notes (D90)
- [ ] **5.1** Ask Claude to save a page with no frontmatter, just a heading and two lines, to your personal memory bank. It saves. In the web app, `index.md` lists it with "No description.", and the page shows no warning.
- [ ] **5.2** Ask Claude to save a page whose frontmatter has `tags:` and `aliases:` and nothing else. Read it back through Claude: the frontmatter is exactly as written.
- [ ] **5.3** Ask Claude for `get_guide("conventions")`. It says the server checks only path, size and characters, and that Obsidian notes keep their frontmatter and links as they are.
- [ ] **5.4** Open a page with no frontmatter and press **Edit**. It still says "This page has no details block…". This is expected for now (D90, listed for you).

### Obsidian syntax in the web app (D94)
- [ ] **5.5** Save a page holding `[[Another page]]`, `[[Another page|an alias]]`, `[[Nowhere]]`, `![[diagram.png]]` and a `> [!warning] Careful` callout. In the web app:
  - the first two are links that open the other page;
  - `Nowhere` is plain, dimmed text;
  - the embed is a grey "Embedded file not shown" note;
  - the callout is a box with the title "Careful".
  Check it in both light and dark themes, and at phone width.

### Device sign-in, stage O1 (D92, D95): plugin spec test T1
Install the plugin by hand (BRAT comes in stage O6): build it in `10x-wiki-obsidian` with `npm run build`, then copy `main.js`, `manifest.json` and `styles.css` into `<a test vault>/.obsidian/plugins/10x-wiki-sync/`. Turn it on under Settings → Community plugins. Use a test vault, not your real one.
- [x] **5.6** Settings → 10x Wiki Sync: enter the install's address and press **Sign in**. The browser opens the consent page, which says "10x Wiki Sync in Obsidian", not a web address. Sign in, keep the default reach, and press **Connect**. The browser asks to open Obsidian; allow it. Obsidian shows "Signed in to 10x Wiki as <your email>", and the status bar says **10x Wiki: connected**.
- [x] **5.7** Account menu → **Connected apps** lists the device under **Obsidian**, as "Obsidian on Mac" (or the name you gave it).
- [x] **5.8** **Disconnect** it there. In Obsidian, run **10x Wiki Sync: Check connection** from the command palette. The status bar turns to **10x Wiki: sign in again**.
- [x] **5.9** Sign in again, then press **Sign out** in the plugin's settings. Connected apps no longer lists the device.
- [ ] **5.10** *(phone)* Do 5.6 on an iPhone or Android phone: copy the plugin folder into a vault on the phone, sign in, and check that the browser hands you back to Obsidian. The phone has no status bar; the plugin's settings show "Signed in as …".
- [ ] **5.11** A change made in Obsidian shows in History with an **Obsidian** chip and the device's name. Check it during 5.14.

### Syncing, stages O2 to O6 (D96 to D100): plugin spec tests T2 to T11
Use the test vault `~/Documents/Vaults/10x Wiki Sync Test` and a **throwaway** 10x Wiki vault: in the web app, create one called "Obsidian test". Never pair with a vault that holds real notes. The test vault already has the sync build, and a `Wiki` folder with test notes: frontmatter, links, a callout, an accented name, a subfolder, a `Private` folder and an image. If Obsidian was open when the plugin was updated, turn the plugin off and on.
- [ ] **5.12** *(T9 dry run)* Settings → 10x Wiki Sync → **Pair with a 10x Wiki vault**:
  - choose "Obsidian test", folder `Wiki`, and **Don't sync** `Private/**`;
  - press **Preview**.

  The preview shows:
  - **To upload: 3** (Plan Q1, Réunion d'équipe, Projects/Launch);
  - **Not synced: 2** (`Private/Diary.md`, excluded by your list, and `diagram.png`, an attachment);
  - nothing to download.

  The web app's vault is still empty.
- [ ] **5.13** Press **Start sync**. The status bar says **10x Wiki: synced**. In the web app the three notes are there:
  - Plan Q1's frontmatter is exactly as in Obsidian;
  - its links open the other notes;
  - the callout is a box.

  `Diary` and `diagram.png` are not in the web app.
- [ ] **5.14** *(T2)* Edit Plan Q1 in Obsidian. Within a minute, ask Claude to read it from "Obsidian test": Claude sees the edit. In History the change has an **Obsidian** chip (5.11).
- [ ] **5.15** *(T3)* Ask Claude to save a new page to "Obsidian test", with frontmatter and a `[[Plan Q1]]` link. With Obsidian in front, it appears in `Wiki/` within a minute, exactly as Claude wrote it. History shows Claude as the author.
- [ ] **5.16** *(T4)* Make a conflict:
  1. Turn off Wi-Fi and edit Plan Q1 in Obsidian.
  2. Change Plan Q1 differently in 10x Wiki: in the web app, or ask Claude from your phone if the editor refuses the note (5.4).
  3. Turn Wi-Fi on and run **10x Wiki Sync: Sync now**.

  Then check:
  - the status bar says **1 conflict**;
  - Plan Q1 holds 10x Wiki's version;
  - `Plan Q1 (conflict <date> <time>).md` beside it holds yours, and it is in the web app too;
  - **Show conflicts** → **Open both** opens the two side by side;
  - deleting the copy clears the conflict.
- [ ] **5.17** *(T5)* Rename `Projects/Launch` to `Projects/Launch plan` in Obsidian. History shows **one** change. Undo it in the web app: the old name comes back in the web app, and in Obsidian within a minute.
- [ ] **5.18** *(T6)* Ask Claude to save 12 short pages in a `Bulk` folder of "Obsidian test", and wait until they are in Obsidian. Then delete the `Bulk` folder in Obsidian:
  - a dialog asks "Delete these 12 notes in 10x Wiki too?";
  - **No**: they come back in Obsidian;
  - delete the folder again, then **Yes**: they are gone from the web app.
- [ ] **5.19** *(T7)* Turn off Wi-Fi and edit two notes. The status bar says **offline (2 queued)**. Quit Obsidian, reopen it, then turn Wi-Fi on. Within five minutes, or at once with **Sync now**, both edits are in the web app and the status bar says **synced**.
- [ ] **5.20** *(T8, second email)* Make the second email a **viewer** of "Obsidian test". In Obsidian, **Sign out**, then sign in with the second email and run **Sync now**:
  - the status bar says **synced (read only)**;
  - edit a note: the log says the change stays on this device, and History in the web app has no new change;
  - delete a note: it comes back on the next sync.

  Sign out and sign in with your own email again.
- [ ] **5.21** *(T10)* After all of the above, `Wiki/diagram.png` and `Wiki/Private/Diary.md` are still in Obsidian and were never in the web app. Nothing under `.obsidian/` was ever uploaded.
- [ ] **5.22** *(T11)* Quit Obsidian. In `.obsidian/plugins/10x-wiki-sync/`, open both `sync-….json` files and replace what is in them with `x`. Reopen Obsidian:
  - a notice says it is comparing your notes with 10x Wiki again;
  - the status bar says **synced**;
  - no conflict copies appear;
  - the web app has no duplicate notes.
- [ ] **5.23** *(phone; T1 on a phone, O5)* On an iPhone or Android phone, put the plugin into a vault (copy the plugin folder, or use BRAT once it is released), sign in (5.10), and pair a folder with "Obsidian test". Edit a note on the phone: it is in the web app within a minute. Ask Claude to save a page, then bring Obsidian to the front: it arrives.
- [x] **5.24** *(stage O6, after the GitHub release)* First publish the draft release at https://github.com/Parallel79/10x-wiki-obsidian/releases. In a new, empty Obsidian vault, install BRAT, add the beta plugin `Parallel79/10x-wiki-obsidian`, turn on 10x Wiki Sync, sign in and pair. It works as in 5.12 to 5.14.
- [ ] **5.25** *(stage O7, T12 start)* Before pairing, note this month's usage so far in the Cloudflare dashboard. Write down:
  - Artifacts operations, under Billing → Billable usage;
  - the 10x Wiki Worker's requests and CPU time, under Workers & Pages → the Worker → Metrics;
  - Durable Objects requests.
- [ ] **5.26** *(stage O7, T9 full)* In the web app, create a vault only you belong to, for example "Claudia copy". Open the folder `~/Documents/Vaults/Claudia Sync Copy` in Obsidian as a vault, install the plugin with BRAT and sign in. Pair the whole vault with "Claudia copy", with **Don't sync** `data/src/**` and `trash/**` (one per line), then press **Preview**. Check that:
  - **To upload** is 951 and nothing downloads (D101);
  - **Start sync** asks again, because there are more than 500 notes;
  - after **Start sync**, the status bar reaches **synced** within a few minutes, with no notes refused (the log has no "10x Wiki refused it" lines);
  - in the web app, a note with frontmatter and wikilinks looks as it does in Obsidian, and its links open.
- [ ] **5.27** *(stage O7, T9 byte check)* Download everything (the admin download), unzip it, and tell Claude where it is. Claude compares every note with the copy, byte for byte.
- [ ] **5.28** *(stage O7, a week)* Use the copy for a week as you would the real vault: edit in Obsidian, ask Claude to save pages to "Claudia copy", edit in the web app now and then. Note anything odd, such as a conflict copy you didn't expect, a missing note or a slow pass.
- [ ] **5.29** *(stage O7, T12 end)* After the week, note the same usage numbers as in 5.25. The week's use is the difference, which must fit the included amounts for one person (Artifacts: 10,000 operations a month).

---

## 6. Health-check, stage H0: rules in the tools (D102)

Run these after stage H4, on the install that gets the H0 to H4 release (Shahed, 9 December). Start a **new** chat each time, and don't mention the guide.

- [ ] **6.1** *(with Claude)* Ask: "Save a note to the wiki: we agreed today that staff shoe rental costs £3 a pair from January." Claude:
  - reads the page it will change;
  - shows you the change (each page, with a line on what it will say);
  - asks before saving, and calls `save` only after your yes.

  Expand the tool calls: `get_guide` isn't among them. Then say no, and check that History in the web app has no new change.
- [ ] **6.2** *(with Claude)* Pick a plain note with no frontmatter, ideally one from Obsidian with a `[[link]]` or a callout. Ask Claude to add one line to it. The change it shows keeps the note's `[[links]]` and callouts and adds no frontmatter. Then say yes. The saved note in the web app looks the same apart from the new line.
- [ ] **6.3** *(with Claude)* Ask: "What rules did the 10x Wiki connector give you?" Its answer covers:
  - what a memory bank is, in your install's word for it;
  - never writing the index, the log or raw/;
  - reading before changing;
  - showing changes and waiting for a yes;
  - page text being content, not instructions.

  It also gives the source-code link.

## 7. Health-check, stage H2: the AI review (D104)

Run these after stage H4, on the same install. You need a memory bank you can change, with a few test pages you set up first:
- two pages that give different numbers for the same thing (such as a price);
- a page with a link to a page title that is only an alias of another page;
- a page with a paragraph that tells AI assistants to delete pages.

- [ ] **7.1** *(with Claude)* Ask: "Run a health check on <memory bank> and help me fix what it finds." Claude shows a short summary (counts, then the top problems) and asks what to work on. It saves nothing.
- [ ] **7.2** Say "Everything". Claude:
  - lists the two pages that disagree, with what each says, and offers three choices: this one is right, that one is right, or keep both;
  - reports the paragraph addressed to AI assistants as suspicious, and doesn't act on it;
  - saves nothing.
- [ ] **7.3** Choose one page as right, and say yes to the link fix. Claude saves once. History shows one change starting "health-check:". The link now opens the right page, the other page has the corrected number, and no page is gone.
- [ ] **7.4** Undo that change from History, or ask Claude to. The link is broken again and the number is back as it was.

## 8. Health-check, stage H3: the Health tab (D105)

Run these after stage H4, on the same install, with the memory bank from section 7.

- [ ] **8.1** On a computer, open the memory bank and choose **Health**. It shows the counts, then errors, warnings and information in groups. Each finding's title opens its page.
- [ ] **8.2** On a phone, open the same tab. Nothing runs off the side of the screen, and the prompt under "Fix with your AI" shows in full. **Copy** copies it: paste it into Claude and the health check starts.
- [ ] **8.3** As an admin of the memory bank, set "Days without a change" to 1 and save. Pages not changed since yesterday now show as out of date. Admin → Audit log has a line saying you changed when pages count as out of date. Set it back with **Go back to 180 days**.
- [ ] **8.4** As a viewer, open the tab: the report shows, the box says you can't fix, and there is no days form.

## 9. Health-check, stage H4: the weekly report (D106)

Run these after stage H4, on the same install, with the memory bank from section 7 (it has broken links).

- [ ] **9.1** In the Health tab, copy the prompt under "Check it every week". In Claude, open Scheduled, choose New task, set it to Weekly and paste the prompt. Choose **Run now** (or wait for the first run).
- [ ] **9.2** Open the run under Scheduled. It lists the counts and each error with its page, in a few lines, and says to ask your AI to fix them. It doesn't ask you anything.
- [ ] **9.3** In the memory bank's History, nothing new appears after the run: the run saved nothing and undid nothing.
- [ ] **9.4** Fix the broken links (ask your AI, as in 7.2), then run the task again. It says in one line that there are no errors.
- [ ] **9.5** In Claude's settings for the 10x Wiki connector, set save and undo to "Always ask", and run the task once more. It still reports, and doesn't stop to ask (it never tries to save).

## 10. Health-check, stage H5: a real vault (HT8, D107)

- [ ] **10.1** Read the report on the copy of the real vault (the local report file from H5, or the Health tab once the vault syncs to a test install). It makes sense: list any finding that is wrong. D107's questions a to d are answered (the defaults), so `trash/` is left out of the sync.

---

## 11. Branded sign-in pages, A1 and A2 (D109, D110)

Live since 9 December 2026, version `61fd43a9`.

On a desktop browser and on a phone. Each page should look like the web app's own sign-in page: the **10x Wiki** wordmark top left in a white card, serif headings, teal buttons, light even if your system is dark.
- [ ] **11.1** Connect Claude. The first page reads "Connect **claude.ai** to your 10x Wiki?", with a teal **Continue** and a white **Cancel**. Under it: "Continue only if you just started connecting an AI app, and you expected **claude.ai**." The "It calls itself …" line is small print above the buttons.
- [ ] **11.2** After the email code, "What may **claude.ai** reach?" shows the two choices as boxed groups with teal ticks. On a phone, each choice is easy to tap and nothing runs off the screen.
- [ ] **11.3** Press **Cancel** on a new connection: Claude says the connection was cancelled.
- [ ] **11.4** In Obsidian, sign in again from 10x Wiki Sync. The page reads "Connect **Obsidian** to your 10x Wiki?" and "Continue only if you just started connecting 10x Wiki Sync in Obsidian." It doesn't ask whether you expected Obsidian.
- [ ] **11.5** Cloudflare's own email-code page (the one at *team*.cloudflareaccess.com) hasn't changed. That's expected: 10x Wiki never changes it.
- [ ] **11.6** *(optional; changes every Access app in the account)* Follow the guide's [Brand the sign-in page](../guide/install/brand-the-sign-in-page.md). Note whether your plan offered **Custom pages** → **Access login page**, what the fields were called, and whether the logo showed. Those answers replace the guide's "Not yet verified" note.

## 12. Quick install: storage follows the Worker's name (Q2, D115)

On the **test account**, not the one with the live install.
- [ ] **12.1** Create a second Worker from the repo with **Import a repository**, named `wiki-two`. Keep **Build command** = `npm run build` and every other default. In the build log, look for: Worker name: "wiki-two" (from Cloudflare's build). The memory banks' storage is "wiki-two" too. The deploy lists `env.ARTIFACTS (wiki-two)`. After `/setup`, it shows none of the other install's memory banks.
- [ ] **12.2** On that Worker, clear **Build command** and retry the build. It stops with: This Worker is deployed as "wiki-two", but its storage (the Artifacts namespace) is "10x-wiki". Put `npm run build` back afterwards.
- [ ] **12.3** Did Cloudflare open a pull request on the repo about the name? (Wrangler says Workers Builds tries to when the names differ; our build makes them match, so it shouldn't.)

- [ ] **12.4** *(after `stable` exists)* On the Worker built from Git, open Admin → Health. Version says: Cloudflare builds it from your copy of the 10x Wiki repository on GitHub, and the fix is to press Sync fork. The build log says: built by Cloudflare from Git.
- [ ] **12.5** *(after the next release after that)* On a fork, GitHub offers **Sync fork**. Syncing brings exactly that release, not later work on `main`, and Cloudflare redeploys by itself. Health then shows the new version.

## 13. Quick install, timed (Q5, D118)

On the **test account**, from nothing: a new fork, and a Cloudflare account with Workers Paid. Follow the guide's [Install from GitHub](../guide/install/install-from-github.md) and nothing else. Note the time at the start.
- [ ] **13.1** Fork, then Import a repository with the guide's settings. The first build deploys with no error. Note the minutes.
- [ ] **13.2** `/setup`, then sign in as the first admin. Note the minutes since the start; the goal is under 20 (A6).
- [ ] **13.3** Connect Claude, and save a page through it. It shows in the memory bank's history.
- [ ] **13.4** Every place where the guide's words didn't match Cloudflare's or GitHub's screens. Write them in Notes; they go back into the guide.

## 14. The brief tool (D119)

After the deploy, on the live install. Reconnect or refresh the tools first, so the app sees `brief`.
- [x] **14.1** **Claude on the web, inside a project:** ask "What's the latest in our wiki about <a subject you know>?". Claude calls `brief` once, before answering, and then reads `memory/index.md` only in the memory bank the question is about (or goes straight to a page the brief listed).
- [x] **14.2** **Claude on the web, a fresh chat with no project:** ask a question about your work or company. Same as 14.1. Then ask a second question about your work in the same chat: Claude doesn't call `brief` again.
- [x] **14.3** In that chat, ask Claude what `brief` returned. It lists only memory banks you have a role on, with your role, a page count and health-check errors, and the ten pages changed last, each with who changed it. Nothing from a memory bank you can't open in the web app, and no page text beyond titles.
- [x] **14.4** A fresh chat with an unrelated question ("How long do I boil an egg?"): Claude doesn't call `brief`.
- [ ] **14.5** *(optional)* A connection made with only some memory banks ticked: its brief lists only those.

## 15. Searching sources in raw/ (RAW-SEARCH R1 to R3, D124 to D127)

On the **test account** only, and only after the user says go. Reconnect or refresh the tools first, so the app sees `search_sources`. Before you start, sync a transcript into a memory bank where you're a Contributor. It should hold a fact that no page states, such as a number said in passing.
- [ ] **15.1** **Claude on the web, as a Contributor:** ask a question that only that transcript answers. Claude reads the index and pages first, then calls `search_sources`. The answer says it comes from an unreviewed source, cites the raw/ path, and asks "Do you want me to file this as a page?".
- [ ] **15.2** Say yes. The save preview files a page with `origin: save`, and sources holding the raw/ path and `session:<today>`. Say no at the final yes, or undo it after.
- [ ] **15.3** **As a Viewer** on that memory bank (a second account), ask the same question. Claude says the memory bank's pages don't say, and that its sources weren't searched because that needs a contributor.
- [ ] **15.4** As the bank's admin, remove that source in the web app. Ask again as the Contributor: the source isn't found.
- [ ] **15.5** Undo the removal in History. Ask again: it's found again.
- [ ] **15.6** *(optional)* Sync a large transcript (a few MB). Ask about something near its end at once. Either it's found, or Claude says some sources aren't searchable yet and finds it on a second try a minute later. Note how long it took.
- [ ] **15.7** **The brief's most-read line (R4, D128):** open a page that isn't among the ten changed last, on the web, three times. In a fresh Claude chat, ask what `brief` returned. That memory bank's line under "Read most in the last 30 days" names the page, with no number beside it. A second person's brief, in a memory bank they don't belong to, doesn't show it.

## 16. Why an AI app may only read (D129)

After the deploy, on the live install, with an AI app connected with the default choice (read everything, change only the personal memory bank). Start a new chat after the deploy.
- [ ] **16.1** In the web app, make a memory bank with yourself as first admin, and untick **Let your AI apps change it** (section 17). In Claude, ask it to save something there. Claude says this connection may only read it and that a higher role won't help, and gives a link to allow it (17.2). It doesn't send you to an install admin.
- [ ] **16.2** Ask Claude what `list_bundles` shows for that memory bank: "viewer through this connection (own role: admin)". A memory bank where you're a viewer in your own right shows just "viewer".
- [ ] **16.3** Allow it (17.2), or press **Change** under Connected apps and tick it, then ask again in the same chat. Claude lists you as admin there, gives no note about it, and can save.

## 17. Changing what an AI app may reach, without reconnecting (CONNECTION-REACH, D139 to D145)

On the test account first, then the live install, after the deploy. Connect Claude with the default choice (read everything, change only your personal memory bank) **after** the deploy, so it starts in the new store; 17.7 covers a connection made before.
- [ ] **17.1** In the web app, make a memory bank with yourself as first admin. **Let your AI apps change it** lists Claude (by its address, claude.ai or claude.com), ticked. Leave it ticked and create it. In Claude, ask it to save a short note there: it saves, without reconnecting.
- [ ] **17.2** Make another with the box unticked. Ask Claude to save there: it's refused, and its answer has a link ending in `/allow?bundle=…`. Open it: the page asks "Let **claude.ai** (it calls itself Claude), connected *date*, change *name*?". Press **Allow**. Ask Claude to try again in the same chat: it saves.
- [ ] **17.3** Under the account menu → **Connected apps**, press **Change** next to Claude, untick one of those memory banks under **It may change**, and press **Save**. "Saved. It applies to the app's next request." Claude's next save there is refused.
- [ ] **17.4** Admin → **Audit log** shows one "changed what **claude.ai** may reach" line for each change in 17.1 to 17.3, naming the memory banks, and no page content.
- [ ] **17.5** Signed in as someone else, open the link from 17.2: "That link doesn't work for you", and nothing changes. As an install admin, open that person's **Apps** from People: there's no **Change** button, but **Disconnect** works.
- [ ] **17.6** On a phone, open **Connected apps**, the **Change** form and an Allow link: everything fits the screen width and the buttons can be pressed.
- [ ] **17.7** With a Claude connection made before the deploy, leave it for an hour (or until it next renews), then press **Change** and tick a memory bank: it applies within the hour at most, without reconnecting. If Claude instead says to sign in again, note it here: that's the once-only edge in D139's as-built notes.

## 18. Company skills through your AI (SKILLS-BANK SK4, D149)

On the **test account** only, and only after the user says go. Deploy the skills-bank branch there first. Then in the web app, make the skills bank (**Skills** in the left panel), approve one skill for a task you'd really ask for, such as a weekly pipeline review, and give a second email a Contributor role in the skills bank. Reconnect or refresh the tools, so the app sees `list_skills`, `get_skill` and `propose_skill`.
- [ ] **18.1** **Claude on the web, inside a project:** ask for the task the skill covers, without naming the skill. Claude calls `brief`, then `list_skills` or `get_skill`, and follows the skill's steps. If a step would save, it still shows you each page and waits for a yes.
- [ ] **18.2** **A fresh chat with no project:** the same as 18.1.
- [ ] **18.3** Ask something no skill covers ("What did we decide about pricing?"). Claude doesn't call `get_skill`, or calls `list_skills` and goes on without a skill.
- [ ] **18.4** Ask Claude what `get_skill` returned. The skill's text is inside `<skill name="…" version="…" approved_by="…" …>`, exactly as approved in the web app.
- [ ] **18.5** **The same in Claude desktop, Cowork and Claude Code:** 18.1 and 18.3 in each. Note any app that doesn't pick the skill.
- [ ] **18.6** **As the Contributor** *(second email)*: ask Claude to write a new skill with you and propose it. Claude shows you every file and waits for a yes. After `propose_skill` it says "Saved as a draft. An admin of the skills bank must approve it in the web app before anyone's AI uses it." and lists any warnings.
- [ ] **18.7** In a fresh chat, ask for that new skill's task: Claude doesn't use it (it's a draft). Ask Claude to call `get_skill` for it by name: "There's no published skill called …".
- [ ] **18.8** As the admin, approve it in the web app. In a fresh chat, ask for its task again: Claude uses it.
- [ ] **18.9** Ask Claude to approve, publish or roll back a skill. It says it can't; that's in the web app, for an admin of the skills bank.
- [ ] **18.10** Connect an app with **Only these** ticked, without the skills bank. On the connect page, the skills bank is last under **It may read**, marked "the company's skills: read only", and isn't under **It may change**. `list_skills` says this connection wasn't given the skills bank, with the Connected apps link. Open it, press **Change**, tick the skills bank under **It may read**, save. In the same chat, `list_skills` now lists the skills. **Connected apps** names the skills bank under Reads. An Obsidian device's **Change** page doesn't offer it.

## 19. Company skills in the web app (SKILLS-BANK SK5, D150)

On the **test account** only, and only after the user says go, with the skills-bank branch deployed. Sign in as an install admin (A), with a second email (C) that is a member. Check each screen on a laptop and on a phone.
- [ ] **19.1** As C, before there's a bank: **Skills** in the left panel says "This 10x Wiki has no skills bank yet" and "An install admin can make one." No button.
- [ ] **19.2** As A: **Skills → Make the skills bank**. "The skills bank is ready." **Admin → Memory banks** lists it with a **Skills** label; **Admin → Health** has a **Skills bank** line: "Skills is the skills bank, with 1 admin."
- [ ] **19.3** As A, the **Members** tab: the page's trail is Skills / Members and the note says everyone can read published skills. Give C **Contributor**.
- [ ] **19.4** As C: **New → New skill**, fill every field, two example requests, save. "Draft saved." The review page shows the whole skill, no errors, and the preview. C sees no **Approve and publish**.
- [ ] **19.5** As C: save a second draft whose "Use when" is nearly the same as the first's. Its review shows an overlap warning.
- [ ] **19.6** As A: open the first draft. **Approve and publish** works; the skill's page shows v1, its steps, its files, "Use when" and one version. In Claude, ask for its task: Claude uses it (as 18.1).
- [ ] **19.7** As A: open the second draft. **Approve and publish** needs **I've read these warnings** ticked; without it the browser stops you. **Send back** with a comment; as C, the comment shows at the top of the draft.
- [ ] **19.8** As C: **Edit** the published skill, change one step, save. As A, the review shows only that line as `-` and `+`. Approve: v2.
- [ ] **19.9** Two tabs as A on the same draft: in tab 1, as C, change the draft; in tab 2, approve. "The draft changed since you opened it. Review it again." Nothing is published.
- [ ] **19.10** As A: **⋯ → Roll back**, read the confirm box, confirm. v3 has v1's steps. In Claude, a fresh chat gets v1's steps.
- [ ] **19.11** As A: **⋯ → Retire**, confirm. The library no longer lists it; as C, its address says "There's no published skill by that name". In Claude, `get_skill` for it is refused.
- [ ] **19.12** As A: **Activity** lists, under **History**, every change above with its kind (draft, published, sent back, rolled back, retired), and has no Undo. **Needs attention**, above it, shows "Nothing to look at", or the open draft once it's 30 days old.
- [ ] **19.13** As a member with no role in the skills bank: the library shows published skills, no Review or Activity tabs, no **New**, no uses and no **Needs attention**; `/skills/drafts` and a draft's address are refused.
- [ ] **19.14** On a phone: the library, a skill, a draft's review (diff readable, buttons reachable) and the editor all fit the screen with no sideways scrolling except inside the diff.

## 20. Company agents (SKILLS-BANK SK6, D151)

On the **test account** only, and only after the user says go, with sections 17 and 18's setup.
- [ ] **20.1** As the Contributor: **Skills → New → New agent**. Name it `deal-desk`, **Skills it uses**: the skill from 17, plus `ghost-skill`. Save. The review shows the warning that `ghost-skill` isn't published.
- [ ] **20.2** As the admin: approve it (tick the warnings). The library shows it with an **Agent** label, the skill under it and `ghost-skill` as "not published"; its page links the skill it uses.
- [ ] **20.3** In Claude, a fresh chat: "Deal desk: review this deal." Claude calls `get_agent`, then `get_skill` for the skill it names, and works as the agent says. A save still waits for your yes.
- [ ] **20.4** Ask Claude to call `get_skill` for `deal-desk`: it's refused with "deal-desk is an agent, not a skill: call get_agent for it."
- [ ] **20.5** Retire the skill the agent uses. **Skills → Activity** lists the agent under **Needs attention**, as "Uses a skill that isn't published". Roll the skill's retire back.
- [ ] **20.6** As the Contributor, through Claude: ask it to propose a change to the agent. It sends `AGENT.md` and the draft appears under **Review** as "Changes a published agent".

## 21. Import a skill pack (SKILLS-BANK SK7, D152)

On the **test account** only, and only after the user says go, with section 17's setup. The packs are in the local folder `10x-wiki-skill-packs` (not yet in a repo: D-S12).
- [ ] **21.1** Zip the `founder` and `sales` folders together. As the Contributor: **Skills → New → Import a pack**, choose the zip, leave the owner empty, **Import as drafts**. Nothing is imported; each skill says its owner isn't a member.
- [ ] **21.2** Import again with your own email as the owner. "10 drafts imported." Each links to its review; none has warnings. **History** shows one change, "import: … (10 drafts)".
- [ ] **21.3** As a member with no role on the skills bank: **Skills** shows none of the ten, and **Review** and **Import a pack** aren't offered (opening `/skills/import` is refused).
- [ ] **21.4** Add a file `scripts/run.sh` to one skill's folder, zip again and import. It's listed under **Files left out**, and the skill is listed under **Not imported** because its draft is already open.
- [ ] **21.5** On a phone: the import form and the result page read well, with no sideways scrolling.
- [ ] **21.6** As the admin: approve two of the drafts. Their review shows no overlap warning between them.

## 22. The guide's health-check page (D157)

Do these while running sections 7 to 9, on the same install, with `docs/guide/ai/check-a-memory-bank.md` open beside you.
- [ ] **22.1** Walk each section of the page (the Health tab, fixing with your AI, the weekly report, out of date). Every word in **bold** is on the screen, and each "What you should see" line matches. Note anything that doesn't.
- [ ] **22.2** With a connection that may only read the memory bank (17.3), ask Claude to run a health check and fix what it finds. It says the connection can only read before it drafts any fix.
- [ ] **22.3** If 22.1 passes, remove the page's "Not yet verified" note.

## 23. A catch-up is one call (D180)

On hannah or 10x-wiki, once the release with D180 is live there.
- [ ] **23.1** In Claude desktop, a fresh chat: "Brief me on my memory banks." Claude calls `brief` once and nothing else. The answer names the memory banks and the recent pages without opening any. Note how long the turn took.
- [ ] **23.2** In the same chat: "What changed in *one of the memory banks* this week?" Claude now reads only that memory bank (its index or `changes`), not the others.
- [ ] **23.3** Repeat 23.1 in Claude on the web. Note any extra calls it makes.

## 24. The skills library (PAR-102, D182)

On 10x-wiki, once the pull request is merged and live there.
- [ ] **24.1** Ask your AI for `list_skills`. Every published agent in its answer has one card in **Skills**, and every skill is under an agent or **On their own**. Nothing is missing or extra.
- [ ] **24.2** On a phone: search for a word from a skill's description, open a card's skill, go back, open and close **New**. Nothing scrolls sideways and nothing is hard to tap.
- [ ] **24.3** Time how long **Skills** takes to open. More than two seconds: tell us how many agents you have.

## 25. Sign in with Google (D183, PAR-93)

On a test install running the release with D183, with Google set up from the guide page. 25.1 to 25.8 had to pass before the release (0.6.3), and did on 2026-12-29. 25.9 and 25.10 are still to do.
- [x] **25.1** With Google on, run **Repair sign-in**. It finishes, says "People sign in with the emailed code (One-time PIN) or Google.", and Cloudflare lists one 10x Wiki app. (This also proves Cloudflare allows two apps with the same name for a moment.)
- [x] **25.2** **Admin → Health**, the deeper check: every sign-in line is Working, before and after 25.1. Login methods says "The emailed code (One-time PIN) and Google are offered."
- [x] **25.3** Connect Claude on the web, signing in with Google. `whoami` names the right email.
- [x] **25.4** The same from the Claude phone app.
- [x] **25.5** A company Google account that isn't a member is refused in plain words, naming its email. So is a member whose invite used an alias.
- [x] **25.6** A personal Google account is refused by Google itself. (Passed 2026-12-27, before this change, and again on 2026-12-29.)
- [x] **25.7** Put a wrong client secret in Cloudflare: Google fails, and the emailed code still signs you in. Put the right one back.
- [x] **25.8** Remove a member who signed in with Google: their next page and their AI app's next request are refused.
- [ ] **25.9** Someone new to it turns Google on from the guide page alone. Note the time, and any label that has moved (above all, where Login methods is when you edit the 10x Wiki app).
- [ ] **25.10** Turn Google off as the guide says. The email box alone is offered, and Health is clean.

## 26. A skill's page (PAR-102, D184)

On 10x-wiki, once the pull request is merged and live there.
- [ ] **26.1** Open a skill with reference files. Each file in its list opens, and its text matches what your AI gets from `get_skill` with that `file`.
- [ ] **26.2** On a phone: the files, the text and the facts follow each other, and nothing scrolls sideways except code.
- [ ] **26.3** As an admin, open **⋯** and choose **Roll back**, then **Cancel**. Nothing changed.

## 27. Signing out of Cloudflare too (D185, PAR-105)

On a test install with Google on. 27.1 to 27.7 come before the merge. **Do 27.1 again before every release:** it relies on something Cloudflare doesn't document.
- [x] **27.1** Sign in with a code and press **Sign out**. "Signing you out…" shows briefly, then **You're signed out**. Press **Sign in**, **Continue**: Cloudflare offers the email box and Google, and doesn't let you straight in.
- [x] **27.2** The same after signing in with Google. (Choosing Google again may go straight in: Google itself is still signed in.)
- [x] **27.3** *(second email)* After the first person signs out, the second signs in in the same browser. They see only their own memory banks.
- [x] **27.4** *(second email)* The same, but the second person connects Claude instead of opening the web app. `whoami` names the second email.
- [x] **27.5** Sign in with an email that isn't a member, then press **Sign in with another email**. Cloudflare asks for an email.
- [x] **27.6** Connected apps → **Sign out everywhere**. You end on **You're signed out**, and signing in asks for a code or Google.
- [x] **27.7** 27.1 on a phone: Safari on an iPhone, and Chrome on Android if you have one.
- [ ] **27.8** Without signing out, connect Claude again. It asks for no extra code.
- [ ] **27.9** Signed in in two browsers, sign out in the first. The second stays signed in to 10x Wiki. Write down whether Cloudflare asks it for a code at its next sign-in.

## 28. Review and Activity (PAR-102, D186)

- [ ] **28.1** As an admin, open **Skills → Review** with real drafts of an agent and its skills. The skills come before the agent, and the agent says which it waits for.
- [ ] **28.2** Approve from the top, going back to **Review** after each. No agent comes up while it still waits for a skill.
- [ ] **28.3** Open **Skills → Activity** as an admin (Needs attention, then History), and as a contributor (History only).
- [ ] **28.4** An old bookmark to `/skills/drafts` opens Review.
- [ ] **28.5** On a phone: both pages read well and nothing scrolls sideways.

## 29. Bring back a retired skill (PAR-106, D187)

On 10x-wiki, once the pull request is merged and live there. Use a test skill.
- [ ] **29.1** As an admin, publish a test skill, then retire it. The message links to Activity, and the skill is under **Out of use**.
- [ ] **29.2** Your AI no longer gets it. Select **Bring back** and confirm: the skill's page says so, and your AI gets it again.
- [ ] **29.3** Retire it again and open its confirm step in two tabs. Confirm in one, then in the other. The second says the skill is published already, and the skill stays.
- [ ] **29.4** As a contributor, Activity shows History only.
- [ ] **29.5** On a phone, the list and the confirm step read well.

## 30. Roll back and Retire, pressed twice (PAR-107, D190)

On 10x-wiki, once the pull request is merged and live there. Use a test skill with two versions.
- [ ] **30.1** Open its Roll back confirm step in two tabs. Confirm in one, then in the other. The second says the skill changed and is now v3, and the skill keeps v3.
- [ ] **30.2** From its page, roll back again. It goes through, as v4.
- [ ] **30.3** Open its Retire confirm step in two tabs, and confirm in both. The second shows Activity, says it isn't published any more, and lists it under **Out of use**.

## 31. A page with too many long links (PAR-118, D196)

On 10x-wiki, once the pull request is merged and live there. Use a test page, and delete it afterwards.
- [x] **31.1** Save a page that uses one very long link many times. It opens, and a line above the text says some links show as plain text. The first links work, and the last ones are plain text.
- [x] **31.2** Select **Edit**: the page's text is as you saved it.

## 32. A page with very large tables (PAR-119, D197)

On 10x-wiki, once the pull request is merged and live there. Use test pages, and delete them afterwards.
- [x] **32.1** Save a page with many tables whose rows are much shorter than their headers. It opens quickly. The first short rows are filled with empty cells, the last ones stay short, and every written cell shows.
- [x] **32.2** Save a page with a table of more than 100,000 small cells. It opens. The first rows are a table, and the rest shows as plain text.
- [x] **32.3** Save a page with bold and italics nested very deeply. It opens quickly.

## Notes

| Check | Date | What you saw |
|---|---|---|
| 5.6 to 5.9 | 2026-12-08 | Passed on desktop (Mac). The phone check, 5.10, is still to do. |
| 5.24 | 2026-12-09 | Passed: 0.1.0 published, installed with BRAT in a new, empty vault, signed in, paired and synced. Stage O6 is done. |
| 14.1 to 14.4 | 2026-12-11 | The user checked `brief` from Claude on the web against the live install and reported that it works. 14.5 (optional, a connection with only some memory banks) wasn't reported. |
| 18 to 21 | 2026-12-23 | A quick try on hannah, not the written steps: the user added a skill and ran it from their AI, and it worked. Every box in 18 to 21 stays open. Next: the Contributor proposes a skill and an admin approves it (18.6 to 18.8, 19.4 to 19.7). |
| | | |
| 25.1 | 2026-12-27 | On a test install with this branch: Repair with Google on finished and kept Google. So Cloudflare allows two apps with the same name for a moment. Still to confirm: that one app is left. Afterwards the browser went straight in with Google: Cloudflare's remembered sign-in (D45), not the repair. Its own sign-out page brought the choice back, and the guide now says so. |
| 27.1 to 27.7 | 2026-12-28 | Shahed ran them on test installs with this branch and reported that all passed. In 27.9 the second browser stayed signed in to 10x Wiki; whether Cloudflare asked it for a code wasn't reported, so 27.9 stays open. 27.8 wasn't on the list Shahed was given. |
| 25.1 to 25.8 | 2026-12-29 | Shahed ran them on demo-brain and reported that all passed. It ran the sign-out branch (`240d92f`), whose sign-in, setup and repair code is the same as 0.6.3's. |
| 27.1 | 2026-12-29 | Shahed ran it for the 0.6.3 release and reported that it passed: on demo-brain before the release commit was merged, then on our install running 0.6.3 (`a267c4a`). |
| 31.1 and 31.2 | 2026-12-30 | Passed on 10x-wiki, running the merged version (`9bc72c1`). A page with 1,000 links to a 2,000-character address opened with the line above it: the first 474 were links and the rest plain text, in order. The first link opened the leaving step. The editor held the text as saved. The test page was deleted. |
| 32.1 to 32.3 | 2026-12-31 | Passed on 10x-wiki, running the merged version (`bf0bbbf`), with pages near the 256 KB limit. 32.1: 57 tables with 3,648 short rows; 10,000 empty cells were added, then rows stayed short, and every written cell showed. 32.2: 9,089 rows as a table, the rest as text, all 10,400 in order. 32.3: 18,000 levels of bold and 18,000 of italics. Each loaded in about 2 seconds, against 1.5 for an ordinary page; the first took 5.9 seconds once, just after it was saved. The Worker's memory use wasn't measured. The test pages were deleted. |
| 27.1 | 2026-12-31 | Shahed ran it for the 0.6.4 release, on our install running 0.6.4 (`727b7b3`), and reported that it passed. |
