# Plan: Limit how much of a page its links can take up (PAR-118)

A small change, so this is the spec and the plan in one (docs/SDLC.md, section 9).

## What changes for people

Almost nobody sees a difference. When a page's link addresses add up to more than the limit, the first link that doesn't fit, and every link after it, shows as its text. One line above the page's text says:

> Some links on this page show as plain text, because their addresses are too long to show in full.

The saved text doesn't change, and the editor still shows every link.

## The limit

The addresses we write for one page may add up to **1,000,000 characters, or four times the length of its text if that is more**. For a page of up to 256 KB, that is never more than 1,048,576.

- **Why this size:** of the 158 Markdown files in this repo, the guide included, the most any uses is 6,799 characters. A full 256 KB page of ordinary links to websites uses about 500,000.
- **Why it grows with the text:** the generated `index.md` can pass 256 KB in a very large memory bank. With 20,000 pages its links need 1.6 million characters or more, and all of them must keep working. Tried with short, long and non-Latin names: every link stays.
- **Who could notice:** a page near 256 KB made of almost nothing but tiny links. With 37,000 links and no other text, the last 7,000 would show as text. The same goes for a page with thousands of web links and a long name in a non-Latin script, because each web link also carries the page's own address.

Measured in Node on a Mac, first with a prototype and then on the finished code.

| Page | Now | With the limit |
|---|---|---|
| Small pages that repeat one long address (four kinds) | 10 to 60 MB | 1 MB |
| A 256 KB page that does the same | fails with an error | 1 MB, 0.07 s |
| A 256 KB page of ordinary links | 0.4 to 0.9 MB | the same |

This limits link addresses only. Other things a page draws have no limit of ours, and some kinds of page can still be drawn much larger than their text. That was so before, and needs a change of its own.

## Files that change

- `packages/surfaces/web/src/markdown.ts`: one running total for each page drawn. The three places that write an address use it: Markdown links, `[[wiki links]]` (embeds included) and Link notes. Once the limit is reached, no more addresses are written. A repeated address is worked out once for each page, also when the link is refused, is an image or is a wiki link: the review found that repeating the work could be very slow. The sanitiser allows the new line's class.
- `packages/surfaces/web/src/markdown.test.ts`: the tests below. The one that reads the guide is in `scripts/test/build-guide.test.ts`, because a surface may not read files.
- `apps/worker/public/assets/app.css`: the line looks like the existing Link notes box.
- `docs/SPEC.md` 7.1, and D196 in `docs/DECISIONS.md` ("spec 7.1 change").
- The guide: `limits.md`, `web/read-a-page.md`, "Next release" in `whats-new.md`, and the rebuilt `llms-full.txt`.
- `docs/testing/manual-checks.md`: the live check.

No new dependency. Permissions, stored data and markdown-it's version stay as they are.

## Order of work

1. Write the tests. **Done when** the limit tests fail on today's code, and the tests for what must not change pass.
2. Add the limit and the line. **Done when** every test in the file passes, without editing the tests from step 1.
3. Update the spec, the decision and the guide. **Done when** `check-spec` and `check-docs` pass.
4. Run the checks in docs/SDLC.md section 7, take pictures at 1280 and 390 px, and get a fresh review. **Done when** nothing Important is open and CI passes.

## Tests

- Each kind of page measured, for web addresses and links between pages, stays under a fixed size.
- `[[wiki links]]` and Link notes count towards the same limit.
- Past the limit every link's text is still there, in order, and the line shows once.
- Under the limit the line doesn't show. A page that writes the line's HTML itself gets text, not the box.
- A generated index of 20,000 pages keeps every link.
- No page of the guide reaches the limit. Separately, a script compares every Markdown file in the repo, drawn by the old and the new code.

## Risks and how to roll back

- **A real page loses links.** Unlikely, by the numbers above. The line says so, and the text is still there.
- **A later markdown-it update** brings its own limit. Ours counts what we write, so it works with or without theirs.
- **Roll back:** revert the merge through a pull request. No stored data or setting changes.

Merging deploys our live install. Other installs get this with a patch release, which needs its own yes.

## Proof

- The new tests, failing before the fix and passing after it.
- The table above, measured again on the finished code.
- The pictures, and the section 7 output, in the pull request.
- After the merge: the live install serves the merged version, and a test page that repeats a long address opens with the line. That page needs the owner's yes, because it is saved to a live memory bank.
