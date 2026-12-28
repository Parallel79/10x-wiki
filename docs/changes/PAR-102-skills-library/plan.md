# Plan: Skills library redesign (PAR-102)

Builds [spec.md](spec.md).

## How one pull request per step fits with approving first

You approve once, before any code. After that each step is its own pull request.

1. **Now:** a draft pull request with only intent.md, spec.md and plan.md. It waits for your approval (G2), which covers all five steps.
2. **After approval, the same pull request becomes step 1.** I add the seed data and "before" screenshots to its branch. You review and merge it as usual. Nothing merges before approval, and there's no sixth, docs-only pull request.
3. **Steps 2 to 5** each get a new branch from `main` after the step before has merged. They aren't stacked, because every merge deploys the live Worker, so each must be built and tested on what is live.
4. **Every step has its own review and merge** (G3 and G4). The next step waits for both.

| Pull request | Holds | What people see after the merge |
|---|---|---|
| 1 | These three files, seed data, "before" screenshots | Nothing new |
| 2 | Library | The new library; Drafts, History and Health as they are |
| 3 | Skill and agent page | The new page |
| 4 | Review and Activity | The new tabs; old addresses redirect |
| 5 | Docs: final pass | Guide only |

- **If the plan has to change** while building, plan.md changes in that step's pull request. **If a requirement changes**, I stop and ask for a new approval.
- **Docs can't all wait for step 5.** CI fails a screen change with no guide change (D161), so steps 2 to 4 update the pages they make untrue.
- **Stopping early is safe.** After any merge the app is complete and its guide is true.
- **Linear:** the ticket stays In Progress until step 5. Pull requests say "Part of PAR-102". After each merge I check that Linear didn't move it to Done by itself.
- **Release:** nothing reaches `stable` until you ask. I suggest one release after step 5.

## Files that change

| File | Steps | Change |
|---|---|---|
| `apps/worker/src/dev-screens.ts` | 1 | `/__dev/skills-library`: the sample bank below. Local only, never deployed |
| `scripts/screens.mjs`, `scripts/test/screens.test.ts` | 1 | Take a screens file and an output folder; options for full page, scripts off, dark mode, which seed to use, and keeping the filled install between runs (`--state`) |
| `docs/changes/PAR-102-skills-library/` | 1–5 | These files, `screens.json`, `screens-after.json`, `before/`, `after/` |
| `REUSE.toml` | 1 | The screenshots' licence, as for the guide's |
| `packages/core/src/skills.ts`, `index.ts`; `apps/worker/src/skills.test.ts` | 2 | One read, `agentUses`, and its test (added while building, approved 27 December 2026) |
| `packages/surfaces/web/src/skills-groups.ts` and its test | 2, 3, 4 | New: the grouping functions |
| `packages/surfaces/web/src/skills-library.ts` | 2 | New: the library view, moved out of `skills.ts` (622 lines today) |
| `packages/surfaces/web/src/skills-page.ts` | 3 | New: a skill's or agent's page, moved out of `skills.ts` |
| `packages/surfaces/web/src/skills.ts` | 2, 3, 4 | Routes, tabs, skill page, Review, Activity |
| `packages/surfaces/web/src/shell.ts`, `index.ts`, `browser/shell.ts` | 2 | Skills marked as current in the left panel; menus close as the account menu does |
| `apps/worker/public/assets/app.css` | 2, 3, 4 | Cards, rows, filters, menu, file list; `.skills-table` goes |
| `apps/worker/src/web-skills.test.ts` | 2, 3, 4 | Tests on both adapter sets |
| `docs/DECISIONS.md` | 2, 3, 4 | One decision each, with the next free number on `main` that day (D182 is free now) |
| `docs/SKILLS-BANK.md` 6.9, `docs/SPEC.md` 7, `docs/UI-SPEC.md` 2.8 | 2, 3, 4 | What each step makes untrue |
| `docs/guide/skills/*.md`, `llms.txt`, `llms-full.txt`, `images/` | 2, 3, 4, 5 | As listed in each step |
| `docs/testing/manual-checks.md` | 2, 3, 4, 5 | Fix sections 19 to 21; add a section for this change |

Nothing in interfaces, adapters or MCP, and nothing else in core.

## Order of work

### Step 1. Seed data and "before" screenshots

1. Add the sample bank, with invented names: 4 agents, a skill two agents share, a standalone skill, a skill with a reference file, a very long description, an agent naming a skill that isn't published, and some use counts. Drafts: a related set of five (one agent, three new skills, one change to a published skill), one standalone, one sent back.
2. Extend the screenshot script. The guide's own run must give the same images as before, apart from dates and times. A full-page picture makes the window as tall as the page, because the app scrolls inside its panes. Filling the sample bank takes about three minutes, and the whole run about five, so `--state <folder>` keeps it for the next run.
3. Take "before" pictures of the catalog, a skill, an agent, Drafts, History and Health at 1280 and 390px.

**Done when:** one command makes every "before" image from an empty state; `npm run screens` for the guide still works; the test that keeps `dev-screens.ts` out of the deploy passes; the full proof below passes.

### Step 2. Library

1. Write the grouping functions and their tests: groups, shared, standalone, missing names, search, filters.
2. Time `/skills` as it is, on live Artifacts.
3. Build the library view, search, filters and New menu. Rename the Catalog tab to Library. Leave the other tabs.
4. Mark Skills in the left panel. Extend the menu script.
5. Time it again. More than 1 second slower: stop and ask. *Happened: 1.2 s slower for a viewer. Asked, and `agentUses` was approved: now 0.43 s.*
6. Guide: browse-skills (with its picture), make-the-skills-bank, company-agents, write-a-skill-in-the-web, import-a-skill-pack, roll-back-or-retire-a-skill and check-skills-health, wherever they say "catalog", New skill or where Import is.

**Done when:** R1 to R11 pass, plus R29 to R32 for this page; A1, A5 and A8 pass; both timings and the screenshots beside mock 1 are in the pull request.

### Step 3. Skill and agent page

1. Add "part of" to the grouping functions, with tests.
2. Build breadcrumbs, tabs, file list, facts and the ⋯ menu. Read the file being shown and the main file, which the facts beside it come from, where today's page reads them all.
3. Write a failing test for the missing banner after rolling back an only publish, then fix it.
4. Guide: browse-skills, company-agents, roll-back-or-retire-a-skill, review-and-publish-a-skill ("under Versions").

**Done when:** R12 to R17 pass; A2 passes; Roll back and Retire work with scripts off; screenshots beside mock 2, plus an agent and the Versions tab.

### Step 4. Review and Activity

1. Add review order and waits to the grouping functions, with tests: a skill two agents share, a dropped skill, a missing skill, more than 50 drafts.
2. Build Review, in a new `skills-review.ts`. Read every agent's draft first, since they decide the groups. Show checks for the first 50 drafts read, as today; list the rest without them.
3. Build Activity. Redirect the old addresses after the same role check.
4. Guide: review-and-publish-a-skill, check-skills-health, propose-a-skill, write-a-skill-in-the-web, import-a-skill-pack, make-the-skills-bank, roll-back-or-retire-a-skill, browse-skills.

**Done when:** R18 to R28 pass; A3 and A4 pass; screenshots beside mock 3, plus Activity as a bank admin and as a contributor.

### Step 5. Docs, final pass

1. Walk every skills page of the guide against the seeded app. Fix what differs and retake the guide's skills pictures.
2. Read SPEC 7, SKILLS-BANK 6.9 and UI-SPEC against the code.
3. Finish the manual checks: the live library against `list_skills`, a real set of related drafts, a real phone.
4. Take the "after" pictures. Map A1 to A9 to their evidence.

**Done when:** every bold word in those guide pages is on screen; all nine acceptance checks have evidence; the ticket is ready for you to close.

## Risks and how to roll back

| Risk | Handling |
|---|---|
| The library is slow with many agents | Parallel reads, and the 1-second stop in step 2 |
| A draft or count leaks to someone new | A4 checks page source for each role, in steps 2, 3 and 4 |
| The order shown is wrong | A3 approves in the order shown and checks after each one |
| A merge breaks the live app | Each step is tested alone on `main`; after each merge I check the live pages and report |
| Another worktree takes the decision number | Check `main` before each pull request and renumber |

**Roll back:** revert that step's merge through a pull request, latest step first. No stored data, setting or format changes, so a revert is complete. Never move `stable` back or delete a Worker.

## Proof

Each pull request has the real output of:

```
npm run build
npm test
npm run check:licensing
node scripts/check-spec.mjs main
node scripts/check-docs.mjs main
git diff --stat main
```

It also has screenshots at 1280 and 390px beside the mock (scripts off too, where the page has a menu), and a review by a fresh agent that didn't write the code, with its Important findings fixed.
