# Intent: Tidy the docs folder

Author: EM with Shahed | Status: draft | Size: normal | Risk: low (no change to what the product does)

## Problem

`docs/` mixes live specs with finished plans and one-off test records, so people and agents can't tell what is current.

* `CLAUDE.md` tells every agent to read `docs/PLAN.md`, the MVP plan of 4 December, before any work.
* The operating procedure isn't in the repo, though its own setup list says to copy it to `docs/SDLC.md`.
* There are 21 Markdown files at the top level of `docs/`, with no map.
* `docs/` is 24 MB. About 8.6 MB is architecture diagrams drawn on 6 December, before the skills bank. About 11 MB is `docs/changes/`, nearly all screenshots.

**Evidence:** review of `main` at `a4293f5` on 2026-12-28.

## Proposed outcome

"I open `docs/` and see what is true now, what is history, and where new work goes. An agent starting a ticket reads the current process."

1. **Archive** to `docs/archive/`, keeping file names: `PLAN`, `ARTIFACTS-NOTES`, `DOC-CHECK-2026-12-04`, `QUICK-INSTALL`, `AUTH-BRANDING`, `DOCS-PLAN`, `SKILL-REPO`, `testing/s8-self-test.md`, the four files in `testing/guide/`, and `security/` (four reviews and `FIX-PLAN`).
2. **Delete** `docs/architecture/`. Git keeps it.
3. **Delete screenshots** in `docs/changes/` for shipped tickets. Keep intent, spec and plan.
4. **Move** `tests/agent-install.md` into `testing/`.
5. **Add** `docs/SDLC.md`, a public-safe copy of the operating procedure, and `docs/README.md`, a one-page map.
6. **Update `CLAUDE.md`:** read `SDLC.md` instead of `PLAN.md`; new feature specs go only in `docs/changes/PAR-nn-name/`; screenshots are removed once a ticket ships.
7. **Remove live install addresses** from the docs that name them (security fix F24).

## Affected users and systems

* Anyone, person or agent, working in the repo.
* Code comments, scripts, `REUSE.toml` and spec tables that cite moved files.
* People using the product: no change.

## Constraints

* Live specs don't move: `SPEC`, `UI-SPEC`, `IDENTITY`, `HEALTH-CHECK`, `RAW-SEARCH`, `CONNECTION-REACH`, `SKILLS-BANK`, `DRIVE-FIT`, `DECISIONS`, `RELEASING`, `AGENT-INSTALL`, `INSTALL-NOTES`, the licence files, `guide/` and `testing/manual-checks.md`.
* `INSTALL-NOTES` stays because the guide sends technical installers to it.
* Any rule in an archived file that is still in force must first be in `SPEC.md` or another live file.
* `FIX-PLAN` gets a final status before it is archived, without adding detail about open weaknesses.
* Past decisions aren't rewritten. The map says where their cited files went.
* The repo is public: no customer names or private feedback. Check `SDLC.md` for this before committing.
* Code changes are comments only.

## Out of scope

* Rewriting live specs or splitting `DECISIONS.md`.
* Redrawing the architecture diagrams.
* Rewriting Git history to shrink the repo.
* The import files spec (PAR-88), the manual checks backlog (PAR-90) and the security fixes themselves.

## Acceptance checks

* The top level of `docs/` holds only live files, `SDLC.md` and `README.md`.
* No live file, script or code comment cites a path that no longer exists.
* `CLAUDE.md` no longer sends agents to `PLAN.md`.
* `docs/` is under 5 MB.
* No live install address remains in `docs/`.
* Build, tests and the licensing, spec and docs checks pass.

## Success signal

Two weeks later, new specs are only in `docs/changes/`, and no agent has worked from an archived plan.

## Open questions

None that block design. Moving this to Ready for Build accepts two choices: archive the finished plans rather than delete them, and delete the architecture diagrams rather than redraw them.
