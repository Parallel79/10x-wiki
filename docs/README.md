# What is in this folder

**Start here:** [SPEC.md](SPEC.md) says what 10x Wiki is now. [SDLC.md](SDLC.md) says how work gets from an idea to a release. People using the product want the [user guide](guide/index.md).

## Live files

These must be true for the code on this branch.

| File | What it covers |
|---|---|
| [SPEC.md](SPEC.md) | The design as built. The detailed specs below hang off it |
| [UI-SPEC.md](UI-SPEC.md) | The web app's layout and screens |
| [IDENTITY.md](IDENTITY.md) | Sign-in, OAuth, connections |
| [HEALTH-CHECK.md](HEALTH-CHECK.md) | Health checks, the Health tab, the weekly report |
| [RAW-SEARCH.md](RAW-SEARCH.md) | Searching sources |
| [CONNECTION-REACH.md](CONNECTION-REACH.md) | What a connected AI app may reach |
| [SKILLS-BANK.md](SKILLS-BANK.md) | Company skills and agents |
| [DRIVE-FIT.md](DRIVE-FIT.md) | How a Google Drive backend would fit (not built) |
| [AGENT-INSTALL.md](AGENT-INSTALL.md) | The command-line install (not available yet) |
| [INSTALL-NOTES.md](INSTALL-NOTES.md) | Installing by hand, for technical people |
| [DECISIONS.md](DECISIONS.md) | Every decision and why, newest last |
| [SDLC.md](SDLC.md), [RELEASING.md](RELEASING.md) | How we work, and how we release |
| [license.md](license.md), [LICENCE-EXCEPTIONS.md](LICENCE-EXCEPTIONS.md) | Licence |
| [guide/](guide/index.md) | The user guide, served by every install |
| [testing/](testing/manual-checks.md) | Checks a person has to run |

## Where new work goes

- **A feature or change:** `changes/PAR-nn-name/`, with `intent.md`, `spec.md` and `plan.md`. A bug fix has a brief on its ticket instead ([SDLC.md](SDLC.md#bug-fixes)). Don't add a feature spec at the top of this folder.
- **What it changes:** the live files above, in the same pull request, and a decision in `DECISIONS.md`.
- **Pictures of a change:** in its folder while the pull request is open. Link them by commit. They are deleted from `main` once the ticket's last pull request is merged.

## The archive

[archive/](archive/) holds finished plans, reviews and test records. **Don't work from them.** Decisions and code comments cite some by name, such as "FIX-PLAN F4" or "ST12", so the names haven't changed.

| Was | Now |
|---|---|
| `PLAN`, `ARTIFACTS-NOTES`, `DOC-CHECK-2026-12-04`, `QUICK-INSTALL`, `AUTH-BRANDING`, `DOCS-PLAN`, `SKILL-REPO` | `archive/`, same names |
| `security/` (`FIX-PLAN` and four reviews: ID, AZ, AI and ST findings) | `archive/`, same names |
| `testing/s8-self-test`, `testing/guide/` | `archive/`, same names |
| `tests/agent-install.md` | `testing/agent-install.md` |
| `architecture/` | Deleted, out of date. In Git at `a4293f5` |
| Pictures in `changes/` for PAR-93, 102, 104 and 105 | Deleted. In Git at `a4293f5`, and in their pull requests |
| Pictures in `changes/` for PAR-106 | Deleted. In Git at `032f046`, and in pull request #78 |
| Picture lists (`screens.json`, `screens-after.json`) in `changes/` for PAR-102 and PAR-104 | Deleted. In Git at `f2a85bd` |
| `mocks/ui/`, at the top of the repo: the layout mock approved on 6 December 2026 | Deleted, built since. In Git at `f2a85bd` |
