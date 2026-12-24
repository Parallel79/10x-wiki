---
type: reference
title: "10x Wiki Import files: spec"
description: "Spec and staged build plan for importing a zip of Markdown and text files into a memory bank from the web app, as pages or as sources, with a check first and an undo for the whole import."
tags: [project, active]
generated:
  by: "executive"
  at: "2026-12-23"
aliases: ["import files spec", "bulk import", "bulk upload"]
sources:
  - resource: "session:2026-12-23"
  - resource: "docs/SPEC.md (sections 2.2, 6, 7, 9), D33, D36, D58, D87, D90, D103, D126, D152, D177"
---

# 10x Wiki Import files: spec

*v0.1, 23 December 2026. Draft: nothing is built, and section 5 waits for your answers. Read with `docs/SPEC.md`. Where this spec and the code disagree, the build agent stops and asks.*

## 1. Why

A customer who doesn't use Obsidian asked how to upload their data in bulk. Today they can't:
- the web app makes one page at a time;
- an AI app has to write out the text of every file it saves, and one request stops at 4 MiB (D86);
- a restore takes only our own download, into a new memory bank, by an install admin (D58).

**The requirement:** a person with a folder of files gets them into a memory bank by themselves, in one go, and can take the whole import back.

## 2. What it does, in one paragraph

A contributor or admin opens a memory bank, chooses **Import files**, picks a zip of Markdown and text files, and says whether they are **sources** or **pages**. **Check the zip** lists what would be imported and what wouldn't, and saves nothing. **Import** saves everything that passes as one change. An import never overwrites a file. A bad file is left out and listed with its reason; it doesn't stop the rest. **Undo** takes the import back, except for files people have since changed or cited.

**Which to choose**

| | Sources (`raw/`) | Pages (`memory/`) |
|---|---|---|
| For | Documents, reports, transcripts, old drafts | Notes that are already tidy and current |
| Your AI treats them as | Unreviewed: labelled and cited (D124, D125) | What the company knows |
| Found by | `search_sources`, for contributors and admins | Search and the index, for every reader |
| Can be edited | No, read-only once filed | Yes, through the AI. In the web app only if they have frontmatter (D90) |
| Largest file | 5 MB | 256 KB |

## 3. Scope

**In:**
- One zip per import, into one existing memory bank, shared or personal.
- `.md`, `.markdown` and `.txt` files, in UTF-8.
- Check, import, the report, and undo of a whole import.
- Reading zips made by macOS, Windows and common tools (6.2).
- Guide pages, the AI's text for working through imported sources, and manual checks.

**Out:**
- Word, PDF, HTML, CSV, pictures and other attachments. They are listed as left out.
- Converting files, or having a model write pages from them on the server (spec 3: no server-side model).
- Importing from Drive, Notion or another service directly.
- Updating files already imported. A file whose path exists is left as it is.
- Import over MCP or the sync API.
- The skills bank. It has its own import (D152).
- Making the memory bank as part of the import. An install admin makes it first.

## 4. What I checked before designing

| Question | Finding | Where |
|---|---|---|
| Is there an upload to build on? | **Yes.** Restore and skill packs share an upload of up to 32 MB, with origin and form-token checks, and a zip reader hardened against hostile files. | `apps/worker/src/web.ts` (`readUpload`); `packages/surfaces/web/src/zip.ts` |
| Does the zip reader take ordinary zips? | **Not all.** It refuses the whole zip if a name has a non-ASCII character and isn't flagged as UTF-8. I made a zip with `ditto`, macOS's archiver, holding `Café notes.md`: the name was UTF-8 without the flag, and the reader refused it. Skill packs have the same problem. | `zip.ts` (`asciiOnly`); run on 23 December 2026 |
| Can `save` be reused? | **No.** It refuses a save with only `raw/` files, even new ones, and says they are "already filed". It also reads storage once for each `raw/` file, one at a time. D177 measured about 0.66 s for each such read on live Artifacts, so 500 sources would take over five minutes. | `packages/core/src/wiki.ts` (`dropFiledCopies`) |
| Can undo take an import back? | **Not sources.** Undo leaves added sources in `raw/`, and refuses a change that only added sources. It also refuses outright if any page has changed since. An admin would have to remove 500 sources one at a time. | `wiki.ts` (`undo`, `removeSource`) |
| Are imported sources searchable at once? | **Not by themselves.** The catch-up reads them back from storage, for at most 10 s in each search (D126). At 0.66 s a read, that is about 15 sources a search. The import has the text in hand, so it can index it directly. | `packages/core/src/source-search.ts` (`CATCH_UP`) |
| How big can one change be? | A push takes 64 MiB and 50,000 objects. A save is capped at 100 files and 20 MB; a restore at 5,000 files and 32 MB. | `docs/DOC-CHECK-2026-12-04.md`; `pages.ts`; `export.ts` |
| Does that fit in a Worker's 128 MB? | **Not measured.** F26 (a 32 MB restore) was deferred. IF1 measures it before the limits are final. | `docs/security/FIX-PLAN.md` F26 |
| What will page checks refuse? | Mostly pictures from web addresses. In D101's vault, 734 of the 739 refused notes had them. | D101; `pages.ts` (`pageProblems`) |

I haven't checked current Cloudflare docs for this draft. IF1 does that first, for Worker memory and CPU limits, the Durable Object call size and Artifacts push limits, and stops if they contradict this spec.

## 5. Decisions for you (my recommendation for each)

### D-B1. Sources or pages by default?
**My recommendation: neither is preselected.** The person must choose, with one line on each. Sources is listed first, because most bulk data is unreviewed. Hundreds of raw documents as pages would swell the index the AI reads first, and pass old drafts off as what the company knows.

### D-B2. Who may import?
**My recommendation: contributors and admins of the memory bank**, the people who can already save there. It's in the web app only, so an AI can't be talked into a bulk import.

### D-B3. Who may undo an import?
Removing a source takes a bundle admin today (D36).

**My recommendation:** an import of pages, by any contributor or admin, as now. An import of sources, by an admin only, as D36 has it. Both in the web app only.

### D-B4. What if some imported files have been changed or cited since?
Undo today is all or nothing.

**My recommendation: undo the rest and keep those.** Undo keeps a page that was changed later, and a source that a page outside the import cites. It lists what it kept. Otherwise, one edit would make an import of 500 files impossible to undo.

### D-B5. What happens to a page the checks refuse, such as one with a picture from a web address?
| Option | Effect |
|---|---|
| a. Leave it out and list it | Nothing is changed silently. The person can import those files as sources, which allow them |
| b. Turn the picture into a link | More gets in, but we rewrite people's files, and need a rewriter as careful as the check |

**My recommendation: a for now**, and b if real imports lose many files this way. Hidden characters are the one exception. They are taken out of pages, as for anything a person gives the web app (D87), and the report counts the files changed.

### D-B6. How big?
**My recommendation: a 32 MB zip, 1,000 imported files and 20 MB unpacked per import**, if IF1 shows they fit. Bigger sets go in several zips. Files left out don't count. Importing over 200 pages shows a note suggesting sources instead.

## 6. Design

### 6.1 Core
A new file, `packages/core/src/import.ts`, with two calls:
- `checkImport(principal, archive, input)` returns the report and writes nothing.
- `importFiles(principal, archive, input, acting)` makes the same plan again under the bundle lock, saves it and returns the report with the change id.

`input` is `{ bundle, as: "sources" | "pages", folder, zipName }`. `archive` is the `RestoreArchive` that restore and skill packs use.

Both are authorised as `write`. Both refuse any trigger but `web`, any principal with a reach, and the skills bank.

### 6.2 Reading the zip
- **Names:** a name without the UTF-8 flag is read as UTF-8 if its bytes are valid UTF-8. Otherwise, in an import, that one file is left out and listed. A restore keeps refusing the whole zip. Skill packs get the UTF-8 fix too.
- **Words:** the reader's refusals say "restore" and "the zip that Download everything gave you". The caller passes its own words.
- **Unchanged:** a hostile or damaged zip is refused whole. That covers links, paths outside the folder, overlapping entries, impossible compression ratios, zip64 and passwords.
- **Ignored without a line each:** `__MACOSX/`, `.DS_Store`, `Thumbs.db`, and other hidden files and folders. The report gives one count.

### 6.3 Where files go
- Everything goes in one folder: `memory/<folder>/…` or `raw/<folder>/…`. The person can type the folder. Left empty, it's made from the zip's name, as a new page's file name is made from its title (`import`, if nothing is left).
- If everything in the zip is inside one top folder, that folder is dropped, so `Handbook.zip` gives `memory/handbook/leave.md`, not `memory/handbook/Handbook/leave.md`.
- Folders inside are kept as they are, so relative links between the files keep working.
- Names are put in Unicode NFC and otherwise kept. A name `pathProblem` refuses is left out and listed.
- For pages, `.markdown` and `.txt` become `.md`. Sources keep their extension.

### 6.4 What is left out, and listed
Each with its path in the zip and one reason:
- a type that isn't taken;
- text that isn't UTF-8, or is damaged;
- too large;
- empty;
- a page the page checks refuse (`pageProblems`, D-B5);
- two files that would get the same path, ignoring case: both are left out;
- a path that already exists in the memory bank, ignoring case. It says "Already here. Not changed." The content isn't compared.

So importing the same zip into the same folder twice changes nothing the second time, and a corrected zip adds only what was missing.

The limits in D-B6 refuse the whole import, before anything is saved, and give the numbers.

### 6.5 Saving
1. Outside the lock, bring an outdated page index up to date (`upgradeSearch`).
2. Under the lock, list storage once for existing paths, and plan.
3. Save through `writeChange`, as one change of a new kind, `import`. The summary is "import: *zip name* (*n* sources)". The index and log are regenerated as usual.
4. Index the text already in hand: page search and notes, then sources. Neither reads it back from storage. Large updates go in batches of at most 4 MB, so no single Durable Object call carries the whole import.
   - In a memory bank with no files, the first batch replaces the index and sets its format, so the next search or brief doesn't rebuild it.
   - If the source index is at another format, or was never made, it is cleared and its format set first, as the catch-up does.
   - A failure here never fails the import. The report says search may take a while to catch up.

**`ChangeKind` gains `import`** (spec 2.2). Only core sets it (D85). A caller's summary may not start with `import:`. After a rollback to an older release, the change reads as a save.

No frontmatter is added, and no `source_id` is set: a change holds only one. The path rule in 6.4 is what stops double filing.

### 6.6 Undo
Undoing a change of kind `import` differs from other undos:
- It deletes the sources the import added, not only the pages.
- It keeps the files in D-B4. A changed page is found by comparing revisions with one storage listing. If storage still reports a conflict, those paths are kept too, and it tries once more.
- Citations come from the health-check notes (D103), not from reading every page. Where there are no notes, it reads the pages.
- If nothing is left to take back, it is refused, and says why.
- Roles follow D-B3. MCP `undo` on an import is refused as `read_only`, and points to History in the web app.

The undo is one change, so it can be undone. If it removed sources, that takes a bundle admin, as today (F6).

As with any removal, undone files stay in the memory bank's history. The confirm page says so, because someone who imported the wrong folder may expect otherwise.

### 6.7 The web app
- **Import files** is a button on the memory bank's Pages tab, for contributors and admins. An empty memory bank offers it beside **New page**. The address is `/b/<bundle>/import`.
- **The form:** the zip, sources or pages (D-B1), the folder, and two buttons, **Check the zip** and **Import**. It says how many people can read the memory bank, the types taken, and the limits.
- **After a check:** the report, and the form again with the answers kept. The page says to choose the zip again, because browsers forget a chosen file (as restore does).
- **After an import:** "*n* files imported", a link to the folder or to History, how to undo it, and what was left out, grouped by reason. It shows at most 200 lines, then "and *n* more".
- **After importing sources:** a prompt to copy: "Work through the unfiled sources in *name*, ten at a time, and show me the pages you'd write."
- **History** shows an **Imported** chip and the counts, not a list of 1,000 paths.
- It works without JavaScript and at phone width. The upload uses the checks restore has (D52).

### 6.8 The AI's part
- `get_guide("sync")` gains a short section on sources that are already filed by an import:
  - find them with `health_check`, code `unfiled-source`;
  - take about ten at a time;
  - write pages that name the `raw/` path in `sources`, with `origin: save`;
  - don't send the source again;
  - show every page and wait for a yes, as always.
- It doesn't go in the health-check guide, which is at 5,953 of its 6,000 characters (D157).
- No tool, schema or server instruction changes.

### 6.9 Safety
- Imported text is untrusted, as any page or source is: rendered under spec 7.1, and wrapped as untrusted for the AI (D89).
- Hidden characters in a source are kept and shown visibly (D88).
- No file name or text goes in our logs.
- An import isn't an audit-log event. Like a save, it is in the memory bank's history, with who and when.

### 6.10 Effects to expect
- The brief's 10 newest pages will all be imported ones until people make other changes. Importing as sources avoids this.
- Imported pages reach every Obsidian device paired with that memory bank. Sources never sync.
- The health check will list imported sources as unfiled, and unlinked pages as orphans. That is the to-do list, not a fault.

## 7. Stages

Stop after each stage. Build and every test pass before each commit. Merging to `main` deploys the live 10x-wiki Worker, so undo lands before the screen that needs it.

| Stage | Scope | Done when |
|---|---|---|
| IF0 | This spec; your answers to D-B1 to D-B6, recorded in `docs/DECISIONS.md` | You approve |
| IF1 | The vendor docs check; 6.1 to 6.5; the zip names fix; the measurement below | IFT1 to IFT12 pass, and the limits are confirmed or lowered |
| IF2 | 6.6, undo | IFT13 to IFT18 pass |
| IF3 | 6.7 and 6.8, with the guide pages in the same pull request | IFT19 to IFT23 pass; screens shown at desktop and phone width |
| IF4 | Live checks, on the test account first, after you say go | The manual checks below pass |

**IF1's measurement**, in workerd with real Durable Object SQLite, as D126 did: 1,000 pages of 20 KB, 1,000 sources of 20 KB, and four 5 MB sources, each from a real zip. It records time and peak memory where they can be measured, and the time of the first search afterwards.
- **Gate:** the import finishes within half the bundle lock's 60 s lease, with an estimated peak under 100 MB.
- If it doesn't, the limits in D-B6 come down before IF2.
- The simulator isn't live Artifacts. IF4 repeats it there.

**Spec changes land with the stage that makes them true:**
- 2.2, the change kind (IF1);
- section 6, the import's path and limits, and undo (IF1, IF2);
- sections 4, 7 and 9, and a row for this file in the table of detailed specs (IF3).

**Guide pages (IF3):**
- new: `web/import-files.md`, for people with a folder of files, including what to do with Word and PDF files;
- changed: `limits.md`, `web/undo-a-change.md`, `web/create-a-page-or-folder.md`, `web/remove-a-source.md`, `ai/add-a-source.md`, `whats-new.md`, `llms.txt` and `llms-full.txt`;
- **Learn more** on the new screen points to the new page.

**Release:** a minor version, because it adds a feature (D117).

## 8. Tests

On both adapter sets unless noted: in-memory, and Artifacts (local simulator) with Durable Objects.

| # | Test | Pass |
|---|---|---|
| IFT1 | Import as pages, with folders | One change of kind `import`; every file at its path; index and log rebuilt; text byte for byte |
| IFT2 | Import only sources | Saved, though `save` would refuse it; `memory/index.md` lists nothing new |
| IFT3 | Check | The same report as the import; no change, index or log written |
| IFT4 | One of each reason in 6.4 | Each left out with its reason; the rest imported |
| IFT5 | A path that exists, also in another case | Not changed, and listed |
| IFT6 | The same zip twice | The second import saves nothing and says why |
| IFT7 | A macOS zip with accented names; a zip flagged UTF-8; a name that isn't UTF-8 | The first two import, with NFC names; the last is left out alone |
| IFT8 | The hostile zips restore is tested with | Refused whole, in words about importing |
| IFT9 | Over each limit | Refused whole; nothing saved |
| IFT10 | Search straight after | Pages found by `search`, sources by `search_sources`, with no catch-up reads |
| IFT11 | A viewer, a non-member, an install admin with no role, an AI connection, the skills bank | Each refused; a missing memory bank reads the same as one with no role (A4) |
| IFT12 | A save summarised "import: …" | Refused |
| IFT13 | Undo an import of pages | All gone; index and search right |
| IFT14 | Undo an import of sources, as admin and as contributor | Admin: all gone, and out of source search. Contributor: refused |
| IFT15 | Undo after one page changed and one source was cited | Those two stay and are named; the rest go |
| IFT16 | Undo that undo | Everything it removed is back |
| IFT17 | MCP `undo` on an import | Refused; points to the web app |
| IFT18 | Undo of ordinary changes | Unchanged: the existing tests pass as they are |
| IFT19 | The form as each role | Shown to contributors and admins only |
| IFT20 | Upload without the token, or from another origin | Refused (D52) |
| IFT21 | File names and text holding HTML | Shown as text in the report |
| IFT22 | A zip over 32 MB | The "Zip too large" page, in words about importing files |
| IFT23 | The sync guide's section | Present; other topics and every output schema unchanged (D76) |

**Manual checks** (added to `docs/testing/manual-checks.md` in IF3):
1. Zip a folder in Finder, with an accented file name, and import it as sources. Do the same with a zip made in Windows Explorer.
2. Ask Claude something only a source answers. It answers, says it's unreviewed, and cites the `raw/` path.
3. Copy the prompt from the result page. Claude works through ten sources and waits for a yes.
4. Undo the import in History. What was cited stays, and the rest is gone.
5. Import 1,000 files into a test memory bank. Note the time, and the time of the first search and brief afterwards.
6. Someone who hasn't seen the feature imports their own folder using only the guide.

## 9. Open questions
1. **What does the customer have?** If it's mostly Word and PDF files, this doesn't solve their problem on its own, and conversion should be designed before IF1. Ask for the formats, the number of files and the total size.
2. **What do common exports look like?** Notion, Confluence and Google Docs exports weren't tested. One real export of each before IF3 would show how much gets left out (D-B5).
