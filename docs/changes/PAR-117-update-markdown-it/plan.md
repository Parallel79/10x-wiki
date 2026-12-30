# Plan: Update markdown-it (PAR-117)

A small change, so this is the spec and the plan in one (docs/SDLC.md, section 9). The numbers come from a trial in a throwaway copy of `main` at `82cd7a5`. Nothing from it is on this branch.

## Question for the owner

The intent says pages look as before. That holds for ordinary pages, but not for four rare shapes. **Are these acceptable?** Saved text never changes, only how it is drawn.

| Markdown | 15.0.3 | 15.3.0 |
|---|---|---|
| An empty list item, blank lines, then more items | Splits into two lists | One list |
| A link definition (`[a]: /u`), then straight after it, with no blank line, an indented line or an empty list marker | Code block, or an empty list | Ordinary text |
| Inside a quote, a rule (`---`), then a tab-indented `>` line | Stays in the quote | A code block after the quote |
| A bare web address ending in a backslash and a full stop | The full stop is part of the link | It isn't |

## What the trial showed

| Check | Result |
|---|---|
| The repo's 156 Markdown files, as pages and in the editor | Same on both versions |
| The 90 guide pages | Same on both versions |
| 60,000 random short texts | 258 differ, all of the four shapes above |
| Load and save without an edit, all of these texts | Exact on both versions |
| Build and type-check; the 443 tests in `packages/surfaces` and `scripts/test` | Pass on 15.3.0. The full suite wasn't run |
| Nine hostile patterns at 2,000, 4,000 and 8,000 repeats | Linear on both; 15.3.0 up to about 6 times faster |
| Size of `editor.js` | 344 KB to 349 KB |

## Files that change

- `packages/surfaces/web/package.json`, `packages/surfaces/web-editor/package.json`: `15.0.3` becomes `15.3.0`, still exact.
- `package-lock.json`: also moves `linkify-it`, which finds bare web addresses for markdown-it, from 6.1.0 to 6.1.3. Nothing else moves, and `prosemirror-markdown` shares the same single copy.
- `NOTICE`: the two versions, written by `scripts/check-bundle-licences.mjs`.
- `packages/surfaces/web/src/markdown.test.ts`, `packages/surfaces/web-editor/src/source.test.ts`: new tests.
- `docs/DECISIONS.md`: a short decision with the new version and the four shapes, since D38 names 15.0.3. It takes the next free number.

No renderer, editor or sanitiser code changes.

## Order of work

1. Add hostile-input tests for the page view and the editor: nested images, nested brackets, long open link labels. **Done when** they pass on 15.0.3, which shows they are fair. They guard against a slowdown; they don't reproduce one.
2. Update the two pins, the lock file and `NOTICE`. **Done when** `npm ls markdown-it` shows one version, and the build and licence check pass.
3. Add tests for the empty list item and the link definition, for both the drawing and the exact save. **Done when** they pass on 15.3.0.
4. Write the decision, and run every check in docs/SDLC.md section 7. **Done when** they pass and a fresh reviewer leaves nothing Important open.
5. Just before asking for the merge, look for a markdown-it release after 15.3.0. **Done when** the pull request says what was found. A newer version means running the comparison again.

## Risks and how to roll back

- **15.3.0 is new:** it came out on 2026-12-30. Step 5 covers this.
- **The editor reaches into markdown-it:** it wraps the built-in `link` rule through a private list. The trial's editor tests pass, and so does the type-check.
- **Roll back:** revert the merge through a pull request. No stored data or setting changes.

## Proof

The output of each check, the comparison above run again on the final commit, and `npm ls markdown-it`. Docs: none expected, because the guide describes none of the four shapes; step 4 confirms it.
