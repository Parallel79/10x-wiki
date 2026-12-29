# Plan: Tidy the docs folder (PAR-108)

Builds [spec.md](spec.md), in one pull request: this draft one, once approved.

## Files that change

| File | Change |
|---|---|
| `docs/archive/` | 17 files moved here, each with a line at the top; `FIX-PLAN`'s status |
| `docs/architecture/` | Deleted |
| `docs/changes/PAR-93…`, `PAR-102…`, `PAR-104…`, `PAR-105…` | Pictures deleted |
| `docs/tests/agent-install.md` | Moved to `docs/testing/` |
| `docs/README.md`, `docs/SDLC.md` | New |
| `CLAUDE.md`, `README.md` | What to read first; links |
| `docs/SPEC.md`, `RELEASING.md`, `HEALTH-CHECK.md` (an older dead path, its status, names), `INSTALL-NOTES.md`, `AGENT-INSTALL.md`, `RAW-SEARCH.md`, `CONNECTION-REACH.md`, `SKILLS-BANK.md` (and its status), `testing/manual-checks.md` | Paths; in `manual-checks.md`, the live address |
| `docs/guide/images/screens.json` | The path in its "about" note |
| `apps/worker/src/pages.ts`, `worker.test.ts`, `web-help.test.ts` | Paths in comments and in one test's name |
| `packages/core/src/health.ts`, `packages/surfaces/mcp/src/index.ts`, `packages/surfaces/web/src/guide.ts`, `help.ts` | Paths in comments |
| `scripts/` (`build-docs-zip`, `build-guide`, `check-docs`, `screens`, `worker-name`, `write-build-info`, three tests), `wrangler.jsonc` | Paths in comments |
| `docs/DECISIONS.md` | One decision, with the next free number on `main` that day |

A search in step 3 decides the final list. If it finds a file not named here, this table is updated in the same commit.

## Order of work

1. **Rules still in force.** Read the 17 files against the live ones and make the table. Known so far: the nightly backup needed before a second install, scheduled filing and the Drive adapter come from `PLAN` and are already in `SPEC.md` (sections 10, 5 and 2). **Done when:** every rule in force has a live place. If one needs more than a sentence added to a live file, stop and ask.
2. **Move and delete.** Moves in a commit of their own, so Git follows them; then the top lines, `FIX-PLAN`'s status, the deletions and the addresses. **Done when:** A1, A2 and A6 pass, and no live address is left.
3. **Citations.** Change the paths, then list every `docs/…` path in live files and test that each exists. **Done when:** A4 and A7 pass.
4. **New pages.** `SDLC.md`, `README.md`, `CLAUDE.md`, the decision. Read `SDLC.md` once only for names, customers and private matters. **Done when:** A5 passes and `README.md` fits on one page.
5. **Checks.** Build, the full test suite in the background, licensing, `check-spec`, `check-docs`, and the pictures in merged pull requests. **Done when:** A8 and A9 pass, with the output in the pull request.
6. **Review.** A fresh reviewer that didn't do the work checks the diff against the spec and plan. **Done when:** Important findings are fixed, each acceptance check has its evidence, CI passes, and the pull request is ready for you.

After the merge, with your yes: the procedure's master page gets the rule about pictures, so the two copies agree.

## Risks and how to roll back

| Risk | What stops it |
|---|---|
| A rule in force disappears into the archive | Step 1 comes first, and its table is in the pull request |
| A comment edit breaks code or `wrangler.jsonc` | A7, the build and the full suite |
| Something private in `SDLC.md` | A read for that alone, the reviewer, and your review |
| Another branch cites an old path | Only PAR-106 is open. Whichever merges second runs the search in step 3 again |
| An agent in an older worktree still reads `PLAN.md` | It gets the new `CLAUDE.md` when it merges `main` |

**Roll back:** revert the merge through a pull request. No data, setting or stored format changes.

## Proof

The output of A1 to A9 in the pull request, with the table from step 1 and the list of paths from step 3.
