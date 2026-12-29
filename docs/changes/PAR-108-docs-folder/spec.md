# Spec: Tidy the docs folder (PAR-108)

Status: approved on 2026-12-28, with yes to both questions.

From [intent.md](intent.md). Checked against `main` at `a4293f5`.

## Requirements

1. `docs/archive/` holds the 17 files the intent lists, in one flat folder, with their names unchanged. They are moved with `git mv`, so their history follows.
2. Each archived file starts with one line: archived, on what date, what is current instead.
3. Before a file is archived, every rule in it that is still in force is in a live file. A table in the pull request shows where each one is.
4. `FIX-PLAN` says which fixes are done and which are open and tracked privately. It says no more about the open ones than it does today.
5. `docs/architecture/` is gone, and so is every `.png` under `docs/changes/` that belongs to a merged ticket. Every intent, spec, plan and list of screens stays.
6. `docs/tests/agent-install.md` is `docs/testing/agent-install.md`.
7. `docs/README.md` fits on one page: the live files and what each covers, where new work goes, and where each moved or deleted file went.
8. `docs/SDLC.md` holds the working procedure, safe for a public repo.
9. `CLAUDE.md` (and `AGENTS.md`, which links to it) says to read `docs/SPEC.md` and `docs/SDLC.md` before any work. It says where new specs go, and that a ticket's pictures leave `main` once it ships.
10. No live file cites a path that doesn't exist. "Live" is everything except `docs/DECISIONS.md`, `docs/archive/` and the folders of shipped tickets, which are records.
11. No file in the repo names a live install's address.
12. The owner added on 2026-12-28, after the review: `SPEC.md` section 5 says scheduled filing isn't built and gains three rules an archived review held; `HEALTH-CHECK.md` and `SKILLS-BANK.md` say they are built; names of people from private conversations are removed.
13. Nothing a person or an AI app sees changes. Code changes are comments, plus one test's name that quotes a path.

## Design

**Live after this, at the top of `docs/` (16 files):** `README`, `SDLC`, `SPEC`, `UI-SPEC`, `IDENTITY`, `HEALTH-CHECK`, `RAW-SEARCH`, `CONNECTION-REACH`, `SKILLS-BANK`, `DRIVE-FIT`, `AGENT-INSTALL`, `INSTALL-NOTES`, `DECISIONS`, `RELEASING`, `license`, `LICENCE-EXCEPTIONS`. Folders: `guide/`, `changes/`, `testing/`, `archive/`.

**Citations.**
- A citation with a path (`docs/QUICK-INSTALL.md Q2`) gets the new path.
- A citation by name only (`FIX-PLAN F4`, in about 15 code files) stays. The name still finds one file, and the map lists it. This keeps the change small.
- `SPEC.md`'s table of detailed specs loses the rows for archived files, and gains one line pointing to the archive. Section numbers don't change.
- `DECISIONS.md` is not edited, except to add this change's own decision.

**`SDLC.md`.** The procedure's sections 1 to 9 (roles, flow, intent, handoff, spec, plan, test, deploy, decision rules) and how we learn from bugs. Left out: the setup list, and how we choose what to build and follow customers, which are company matters. It says "the owner", as `RELEASING.md` does. Where the procedure and the repo differ on a command, the repo's is used (`check-spec.mjs origin/main`, not `main`). It says at the top that the master copy is kept elsewhere.

**Pictures.** The merged pull requests show their pictures by commit, except #74 (PAR-105), which uses its branch's name. Ticket branches are kept, so all of them still show after this. #74's would break if its branch were deleted.

**Unchanged:** the user guide's pages, the app, the tools, settings, data, and what a release contains.

## Acceptance checks

| # | Check | Requirements |
|---|---|---|
| A1 | `ls docs` shows the 16 files and 4 folders above; `ls docs/archive` shows 17 files | 1, 5, 6 |
| A2 | The first lines of each archived file; `FIX-PLAN`'s status read against the code and the tickets | 2, 4 |
| A3 | The table of rules still in force, each with its live place | 3 |
| A4 | A search for every `docs/…` path in live files finds only paths that exist | 10 |
| A5 | A search for install addresses and customer names finds none in what this change adds, and no live address in the repo | 8, 11, 12 |
| A6 | `docs/` is under 5 MB (about 3.7 MB expected) | 5 |
| A7 | The diff outside `docs/`, `CLAUDE.md` and `README.md` changes only comments, one test's name that quotes a path, and the note at the top of `screens.json` | 13 |
| A8 | Pictures in one merged pull request for each of PAR-93, PAR-102, PAR-104 and PAR-105 still open, where it has any | 5 |
| A9 | `npm run build`, `npm test`, `npm run check:licensing`, `check-spec` and `check-docs` pass | 13 |

## Concerns

- **Security.** The reviews are already public. Moving them neither hides nor newly reveals anything. The open fixes have their own private tickets.
- **Privacy.** Removing an address from `main` doesn't remove it from Git history. Rewriting history is out of scope.
- **An open question in `FIX-PLAN`** (D-H, the documented size limit for AI apps) is still listed in manual check 4.4. The check stays and gets the new path.
- **Deploy.** Merging redeploys the live Worker, with comment changes only.
- **PAR-106** is open and adds pictures and a decision. Whichever merges second takes the next decision number. Its pictures stay until it has merged.
- **Docs.** Guide: none, because nothing a person or AI sees changes.
- **Permissions, data, licence:** none. Licence notices stay valid: `REUSE.toml`'s rule for `docs/changes` pictures stays, for tickets in progress.

## Questions for Shahed

1. **A line in `CLAUDE.md`.** Your other worktree has an uncommitted edit: "It's public, so never name a customer in it, or in an issue or PR." Shall I include it here? I recommend yes: it is the same rule as in the procedure.
2. **What `SDLC.md` leaves out.** Is it right to keep the setup list, and how we choose work and follow customers, out of the public repo? I recommend yes.
