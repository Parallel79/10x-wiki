# Plan: Skills History, newest first (PAR-104)

A small change, so this is the spec and the plan in one. No code until it is approved.

## Reproduced

A throwaway test on `main` (352b3ed), not kept:

| Adapter set | Changes | Limit | First one shown | Newest shown | Page says older ones are hidden |
|---|---|---|---|---|---|
| memory | 107 | 100 | the oldest | no | yes |
| Artifacts | 8 | 3 | the oldest | no | yes |

So both halves of the ticket are real.

## Requirements

1. History lists the bank's changes newest first. Changes with the same time keep the reverse of the order they were made in.
2. With more changes than the limit (100 on the page), it shows the newest ones, and "Older changes aren't shown" appears. With no more than the limit, it doesn't.
3. Who may see it doesn't change: contributors and admins; viewers are refused.

## Files that change

| File | Change |
|---|---|
| `packages/core/src/skills.ts` | `bankChanges` reads the whole history with `bankHistory` (already imported there), returns the last `limit` reversed, and sets `more` when there were more |
| `apps/worker/src/skills.test.ts` | New test for 1 and 2, on both adapter sets |
| `apps/worker/src/web-skills.test.ts` | The existing History test also checks the order on the page. A viewer's refusal on the page already has a test; the new core test checks it too |

Unchanged: the signature of `skillsBankChanges`, interfaces, adapters, the page's words and layout, MCP, stored data. No decision entry: the design already says newest first. Docs: none, because the guide already says History is newest first and shows the latest 100 changes, which becomes true for the skills bank too.

## Order of work

1. **Failing test.** Done when it fails on both adapter sets for the reason above.
2. **The fix in core,** without editing the test. Done when it passes on both.
3. **Proof and review.** Done when everything under Proof is in the pull request, and a fresh reviewer's Important findings are fixed.

## Proof

- The new test failing, then passing. On the Artifacts set every change takes about 5 seconds, so 100 of them don't fit in a test: there it uses a handful of changes and a small limit. In memory it uses more than 200 changes, so the default limit of 100 and reading past one page of storage are both covered.
- `npm run build`, `npm test`, `npm run check:licensing`, `check-spec`, `check-docs`, with their output.
- Pictures of `/skills/history` at 1280 and 390 px, beside PAR-102's "before" ones.

## Risks and how to roll back

- **Reading the whole history costs more than one page of it.** A skill's page already does the same read on every visit. It asks storage for 200 changes at a time, so a bank with 1,000 changes takes 5 reads. Asking storage for the newest first would be quicker, but changes the storage interface and both adapters: not worth it now.
- **Order of merging.** PR #73 (PAR-102 step 3) also edits `web-skills.test.ts`. The two can merge in either order; whichever is second takes `main` in first.
- **Roll back:** revert the merge through a pull request. No data, setting or format changes.
