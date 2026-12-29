# Spec: Faster CI without losing any check (PAR-115)

## What was measured (29 December 2026)

- **The cost is starting `git`, not disk or saves.** The slowest test ("every draft once, grouped by agent", both adapter sets) started 9,264 `git` processes in 179 s on a laptop, one after another: about 19 ms each.
- **Only 22 of them are the HTTP backend that pushes use, and none is `gc`.** So a memory disk, `core.fsync=none` and `gc.auto=0` have little to save. The simulator also gives each process a clean Git configuration, so the two settings can't be passed in from outside.
- **Most reads are repeats.** The simulator answers each read with 3 to 6 new processes. The test read 1,293 folders, of which 69 were different, and 403 files, of which 56 were different.
- **Two files are 70% of the work.** In the slow run (52573710826), `web-skills.test.ts` took 1,390 s and `skills.test.ts` 886 s, of 3,270 s over all files. In a fast run (52626848628) they took 626 s and 404 s, of 1,510 s.
- **Releases repeat runs too.** Release 0.6.3 started CI three more times on a commit `main` had already tested: `stable` and two tags.
- **The GitHub rules require no check today** (open question 3). `main` and `stable` have no branch protection and no ruleset. Nothing needs updating there.

## Requirements

1. `ci.yml` runs on pull requests and on pushes to `main`. It doesn't run on pushes to other branches, to `stable`, or of tags.
2. A newer commit on a pull request cancels that pull request's older run.
3. A run on `main` is never cancelled by a later merge. Every merge gets its own result, and its own `spec` check against the commit before it.
4. `web-skills.test.ts` and `skills.test.ts` are split along their existing parts. No file made from them takes more than 40% of the time to run all the tests on one runner.
5. In those files, one test asks git for the same object (a folder or a file, named by the hash of its content) once. Which commit is newest, the history, every save and every push still go to real git each time.
6. A CI run takes under 5 minutes on typical runners, and under 10 on the slowest one seen, counted to the end of its longest job.
7. The same tests run: the same names, 1,838 passed and 33 skipped or more. No test is removed, skipped, retried, or given a longer limit.
8. Every check in `ci.yml` still runs: build with the layer check, tests, licensing, `reuse lint`, and `spec`. The jobs are `build`, `spec` and, for the tests, `test` in four parts.
9. Permissions stay read-only and pinned actions stay pinned.

## Design

**When CI runs.** `on: pull_request` and `on: push: branches: [main]`. The concurrency group is the pull request's number, or the commit on `main`, with `cancel-in-progress`. A group shared by all of `main` would let a second merge cancel the first one's run, and the `spec` check for that first merge would never happen.

**Cheaper reads.** A test helper wraps the Artifacts binding for the skills tests. It keeps what `readTree` and `readBlob` returned, by repo and object hash, for the life of one test's adapters. The same hash always means the same content, so a kept answer can't be out of date. Missing objects and errors aren't kept. It isn't a mock: real git gives every answer, and everything else passes straight through. `artifacts.test.ts` and the conformance tests don't use it, so the adapter is still tested against the bare simulator.

**Split files.** Shared set-up moves, unchanged, into two helper files. The tests move, unchanged, with the same `describe` names, so each test's full name stays the same.

**Not included.** Copying a prepared bank into each test: its state is spread over Artifacts and four Durable Object classes, and sharing it would let tests affect one another.

**Four runners.** Splitting the files and the cheaper reads weren't enough alone: the build job took 10 min 11 s on a typical runner. A runner runs only three test files at a time, so the total was the limit. The tests now run as `npm test -- --shard=1/4` to `4/4` in a job of their own. Three parts took 5 min 37 s, with one on a slow runner; four leave a margin. The tool gives each file to exactly one part, and a failing part doesn't stop the others. Runners are free for a public repo.

**Unchanged:** the product, `npm test`, `docs.yml`, and Cloudflare's builds.

## Acceptance checks

| # | Requirement | How it is checked |
|---|---|---|
| A1 | 1, 2 | The list of runs: one `CI` run for each commit of the pull request, and a cancelled one after two quick pushes |
| A2 | 1, 3 | After the merge: one `CI` run on `main` for the merge commit, finished |
| A3 | 4 | Time for each file in the CI log |
| A4 | 5 | The count of `git` processes for the same test, before and after |
| A5 | 6 | The run's time. For the slowest runner: scaled by the test files this change doesn't touch, compared with the slow run |
| A6 | 7 | The list of test names before and after is the same. CI's totals, added over the four parts. A diff of moved lines shows only moves |
| A7 | 7 | The full suite passes in CI twice in a row on the same commit |
| A8 | 8, 9 | The steps of the finished run, and the diff of `ci.yml` |

## Concerns

- **Security:** none added. Runs from forks still have read-only access.
- **A branch with no pull request has no CI.** Open a draft pull request to get it. The intent asks for this. A pull request that conflicts with `main` has none either, until the conflict is gone.
- **A release relies on `main`'s run,** because `stable` and the tags no longer start one. `docs/RELEASING.md` didn't say to wait for it, so it gains that step.
- **The kept reads could hide a fault** where storage loses or changes an object part-way through a skills test, or where the adapter reads through a repo it has already released. Git can't change one without changing its hash, and the adapter's own tests don't use the helper.
- **Permissions, privacy, licence, stored data:** checked, none.
- **Docs:** nothing in the user guide changes.

## Questions for the owner

None block the work. The intent's open questions are settled as follows:

1. **Targets:** as the intent states them.
2. **`stable`:** no CI there, as the intent's proposed outcome says.
3. **Required checks:** none exist. Whether `main` should require `build`, `spec` and the parts of `test` is a separate decision.
