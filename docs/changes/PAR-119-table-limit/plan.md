# Plan: Limit the empty cells added to a page's tables, and draw nested formatting faster (PAR-119)

A small change, so this is the spec and the plan in one (docs/SDLC.md, section 9).

## What changes for people

Almost nobody sees a difference. When a table row has fewer cells than the header, we add empty ones to fill it. After 10,000 added cells on one page, later short rows stay short: the space at their end is blank, without cell borders. Every cell somebody wrote still shows, and the saved text doesn't change.

A page can also draw at most 100,000 table cells of any kind, counting each row as one more. The rows after that, and any later table, show as plain text. (Added with the owner's yes on 2026-12-30, after the first version of this plan.)

## The limits

**10,000 added cells for one page**, shared by all its tables.

- **Why this size:** none of the 160 Markdown files in this repo, the guide included, has a single added cell. A table with 2,000 rows that each leave out five cells would just fit.
- **Why it doesn't grow with the text:** the largest generated page, `index.md`, has no tables.

**100,000 cells and rows for one page.** Cells take more memory than other text, and a Worker has a fixed amount. A 256 KB page of ordinary table text has about 30,000, and one of spaced single digits about 70,000. Only tables of very short cells reach the limit: with one character in each cell, from about 100 KB for one column and 130 KB for two. Rows count because a row takes about as much memory as a cell.

Measured in Node on a Mac with a prototype outside the repo. Times vary from run to run.

| Page | Now | With the change |
|---|---|---|
| 9 KB, short rows in wide tables | 3.8 MB, 0.9 s | under 0.3 MB, under 0.1 s |
| 256 KB of the same kind | fails to draw | 0.9 MB, 0.3 s |
| 112 KB of nested italics | 1.6 s | under 0.1 s |
| 225 KB of nested italics | 8 s | about 0.15 s (at 254 KB) |

The prototype and today's code gave the same result for all 160 files, 40,000 random texts, 40,000 random tables (18,889 of them with added cells) and 60,000 random pieces of HTML. With the limit set to 0, no written cell was lost.

## Files that change

- `packages/surfaces/web/src/markdown.ts`
  - **Tables:** wrap markdown-it's own `table` rule, as the editor already does with its `link` rule. While the rule runs, count the cells written in each row. A cell past that count is an added one: it uses up the page's limit, or isn't created once the limit is gone. This happens while the page is read, so left-out cells take no memory. Before a row that would pass the 100,000, the table is ended, and its other rows become one ordinary paragraph. (Changed after the review: left to markdown-it, a row that looks like a link definition would vanish.)
  - **Sanitiser:** keep a count of the open tags by name. A closing tag with none open is dropped straight away, as now. Any other closes tags from the end of the list until it reaches its own. The result is the same, without going through the whole list.
- `packages/surfaces/web/src/markdown.test.ts`: the tests below.
- `docs/SPEC.md` 7.1, and D197 in `docs/DECISIONS.md` ("spec 7.1 change").
- The guide: `limits.md`, "Next release" in `whats-new.md`, and the rebuilt `llms-full.txt`.
- `docs/testing/manual-checks.md`: the live check.
- `docs/changes/PAR-118-link-limit/`: its three pictures are deleted, now that its pull request is merged. The links in that pull request keep working.

No new dependency. Permissions, stored data and markdown-it's version stay as they are.

**The editor** also fills short rows when it shows a table. That happens in the browser of the person editing, not on the server, and is out of scope here.

## Order of work

1. Write the tests. **Done when** the limit and speed tests fail on today's code, and the tests for what must not change pass.
2. Change the sanitiser. **Done when** the nesting tests pass.
3. Add the limit on cells. **Done when** every test in the file passes, without editing the tests from step 1.
4. Update the spec, the decision and the guide, and delete the pictures. **Done when** `check-spec` and `check-docs` pass.
5. Run the checks in docs/SDLC.md section 7, take pictures of a table past the limit at 1280 and 390 px, and get a fresh review. **Done when** nothing Important is open and CI passes.

## Tests

- Pages with short rows, in one wide table and in many, stay under a fixed size.
- The limit is shared by the page's tables, and starts again for the next page.
- Past 100,000 cells and rows, the rest shows as text and none of it is lost. The largest ordinary tables don't reach it.
- Past the limit on added cells every written cell is still there, in order and in its column. Included: rows with and without outer pipes, `\|`, column alignment, and tables inside quotes and lists.
- An ordinary table with a few short rows comes out exactly as before.
- Deeply nested bold, italics and strikethrough draw within a time limit, with the same HTML as before.
- The sanitiser still balances wrong or missing closing tags as it does now.

## Risks and how to roll back

- **A real table looks uneven.** Unlikely, by the numbers above, and nothing written is missing.
- **A markdown-it update changes its table rule.** The tests above would fail, so it can't go unnoticed.
- **The sanitiser is a security control.** Its list of allowed tags and attributes isn't touched. The build repeats the random comparison of old and new output, and the reviewer is asked to look at this first.
- **Roll back:** revert the merge through a pull request. No stored data or setting changes.

Merging deploys our live install. Other installs get this in the same patch release as PAR-118, which needs its own yes.

## Proof

- The new tests, failing before the change and passing after it.
- The table above, measured again on the finished code, and the comparison of old and new output.
- The pictures, and the section 7 output, in the pull request.
- After the merge: the live install serves the merged version, and a test page of each kind opens quickly. Those pages need the owner's yes, because they are saved to a live memory bank.
