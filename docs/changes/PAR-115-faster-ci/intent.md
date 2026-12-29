# Intent: Faster CI without losing any check

Author: PM agent for Shahed | Status: draft | Size: normal | Risk: low

## Problem

CI has become slow, and it slows every pull request, every merge to main and the release report. Profiled on 29 December 2026 from the last 15 runs of `ci.yml`:

* `npm test` is 96 to 98% of the build job. The rest of the job takes about 25 seconds.
* The same commit took 635 s in one run and 1,432 s in another, so runner speed varies a lot.
* One file sets the pace: `apps/worker/src/web-skills.test.ts` took 1,390 s of a 1,412 s suite in run 52573710826. `skills.test.ts` is next at 886 s. Every other file is 142 s or less. A file's tests run one after another, so more workers do not help while one file dominates.
* Likely cause (not yet profiled inside a test): the local Artifacts simulator runs real git, at about 2 s per save, and each test in `web-skills.test.ts` resets storage first.
* Repeat work: `ci.yml` runs on both `push` and `pull_request`, so each PR commit is tested twice, and the merge to main tests it a third time. The 13 finished runs covered only 5 distinct versions of the code. Eight of the 13 were repeats, out of about 215 minutes of `npm test`.
* Not a problem: the overlap between `npm run build` and `npm test` costs under 1 s. Leave it.
* Locally all tests pass: 1,838 passed, 33 skipped.

## Proposed outcome

1. CI runs once per commit: a PR commit is tested once (as a PR), a merge to main once, and a newer commit cancels the older run.
2. No single test file sets the pace. `web-skills.test.ts` and `skills.test.ts` are split along their existing parts and made cheaper to run, while still using real git.
3. The build job finishes in under 10 minutes on the slowest runner seen so far, and under 5 minutes on a typical one (target to confirm, see open questions).
4. Same coverage: 1,838 passed and 33 skipped before and after (the count may only grow). Every check in `ci.yml` still runs: build, tests, layer check, licensing, `reuse lint`, spec.

## Affected users and systems

`.github/workflows/ci.yml`, the vitest config, `apps/worker/src/web-skills.test.ts` and `skills.test.ts`, the GitHub rules that require CI checks, and the release prepare step, which runs the full checks.

## Constraints

* No test is removed, skipped, retried until it passes, or loosened.
* Keep real git in the Artifacts simulator. No mocks.
* The suite passes twice in a row, to rule out new flakiness.
* If jobs are split or renamed, update the required status checks in the GitHub rules so a merge is never unprotected.
* CI keeps read-only permissions, and actions stay pinned to commits.
* Public repo: nothing private in commits or the pull request.

## Out of scope

Running only the tests for changed code, retrying flaky tests, paid runners, the Cloudflare Workers Builds time, any product behaviour, and pinning the last CI action to a commit ([PAR-113](https://linear.app/parallel79/issue/PAR-113/security-f23-pin-the-last-ci-action-to-a-commit)).

## Success signal

Two weeks after release: the median CI build time over the next 15 runs is under half the median of the 15 profiled runs (about 1,040 s for `npm test`), each commit runs CI once as a PR and once on main, and no test needed a retry.

## Open questions

1. Is under 10 minutes on the slowest runner, and under 5 on a typical one, the right target?
2. Should CI still run on pushes to `stable`, or only on main and pull requests?
3. Which CI checks does the repo's GitHub rule require today, by name? The EM needs the list before it splits any job.

## Suggested order for the EM

1. `ci.yml`: run on pull requests and on pushes to main only, and add concurrency with cancel-in-progress. Zero risk, do it first.
2. Profile one slow test (for example "Review: every draft once, grouped by agent") to confirm where its 2 s per save goes. Report before changing anything.
3. Cut the cost per test: seed state once and copy a snapshot per test, put the simulator's git directory on tmpfs in CI, set `core.fsync=none` and `gc.auto=0` on the throwaway test repos.
4. Split `web-skills.test.ts`, then `skills.test.ts`, along the parts that already pass separately.
5. If still over target: shard with `--shard` across runners.
