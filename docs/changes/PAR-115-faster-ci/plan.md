# Plan: Faster CI without losing any check (PAR-115)

Builds [spec.md](spec.md). On 29 December 2026 the owner asked for the spec, the plan and the build to go ahead without a stop for approval, unless something blocks.

## Files that change

| File | Change |
|---|---|
| `.github/workflows/ci.yml` | When it runs, cancelling older runs, and the tests on four runners |
| `apps/worker/src/testing/git-objects.ts` | New: asks git for each object once |
| `apps/worker/src/testing/skills.ts`, `web-skills.ts` | New: the two files' shared set-up, moved |
| `apps/worker/src/skills.test.ts` | Keeps the bank, drafts, generated files, reach, restore and warnings |
| `apps/worker/src/skills-publish.test.ts` | New: approve, roll back, retire, bring back |
| `apps/worker/src/skills-tools.test.ts` | New: use counts, health, agents, the AI tools, packs, history |
| `apps/worker/src/web-skills.test.ts` | Keeps making the bank, the editor, approving, agents, import, restore, PAR-107 |
| `apps/worker/src/web-skills-library.test.ts` | New: the library and Activity |
| `apps/worker/src/web-skills-page.test.ts` | New: a skill's page |
| `apps/worker/src/web-skills-review.test.ts` | New: Review, and retired skills |
| `apps/worker/tsconfig.json` | Leaves the test helpers out of the Worker's build |
| `docs/DECISIONS.md`, `docs/SPEC.md` section 12, `CLAUDE.md` | The decision, when CI runs, and the new facts for the next agent |
| `docs/RELEASING.md` | A release waits for its merge commit's run on `main` (found in review) |

No product code changes.

## Order of work

1. **`ci.yml`.** **Done when:** a push to the pull request starts one CI run, and a second push cancels it.
2. **List the tests** as they are now, by full name. **Done when:** the list is saved outside the repo.
3. **Cheaper reads.** The helper, used by both skills files. **Done when:** the slowest test passes with fewer than half the `git` processes it started before.
4. **Split the two files.** **Done when:** the list of names is the same as in step 2, and the moved lines are unchanged.
5. **Measure in CI.** **Done when:** requirements 4 and 6 are met. 6 was missed on one runner (10 min 11 s), and just missed on three (5 min 37 s), so the tests run in four parts with `--shard`.
6. **Docs.** **Done when:** `check-spec` and `check-docs` pass.
7. **Review and proof.** A fresh reviewer, then the suite twice in CI on the final commit. **Done when:** Important findings are fixed and each acceptance check has its evidence.
8. **Merge to `main`,** which deploys our live install. **Done when:** CI on `main` passes, and the live install serves the merged tree.

## Risks and how to roll back

| Risk | What stops it |
|---|---|
| A test is lost in the move | A6: the names are compared by a script |
| More files at once make a timing test fail (CLAUDE.md names two) | A7. No limit is loosened: if one fails, the cause is found |
| A merge to `main` goes untested | Requirement 3, checked by A2 |
| Another branch edits the old test files | It takes `main` in and moves its change to the new file |

**Rolling back:** revert the merge through a pull request. No stored data, setting or GitHub rule changes.

## Proof

The five checks in `docs/SDLC.md` section 7, with their real output in the pull request, and the evidence for A1 to A8.
