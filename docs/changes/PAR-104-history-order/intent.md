# Intent: Skills History shows the oldest changes first, and past 100 changes hides the newest ([PAR-104](https://linear.app/parallel79/issue/PAR-104))

The ticket as it stood when work started, 2026-12-28. Size: small.

## Problem

`/skills/history` says "Every change to the skills bank, newest first", but lists the oldest first. It is live today.

From reading the code (not yet reproduced): once a skills bank has more than 100 changes, the page shows only the first 100, so new changes never appear. The page then says "Older changes aren't shown", when the newest are the ones missing.

Found while taking the "before" pictures for [PAR-102](https://linear.app/parallel79/issue/PAR-102). `docs/changes/PAR-102-skills-library/before/history-desktop.png` in [PR #69](https://github.com/Parallel79/10x-wiki/pull/69) shows the wrong order.

## Cause

* `listChanges` returns changes oldest first, as its interface says (`packages/interfaces/src/storage.ts`, `ChangePage`). That is correct.
* `bankChanges` in `packages/core/src/skills.ts` promises newest first, but returns the first page as it comes.

## Suggested fix

In core only: `bankChanges` reads through the pages, keeps the last N and returns them newest first. `skills-generated.ts` already reads all pages the same way. No change to the storage interface or adapters.

PAR-102 rules out core changes, so this needs its own pull request.

## Acceptance checks

* A failing test first, on both adapter sets: the newest change is at the top.
* With more than 100 changes, the newest 100 show and "Older changes aren't shown" is true.
* Contributors and admins still see it; viewers are still refused.

## Timing

Merge before step 4 of PAR-102, which moves this list into the new Activity tab.
