---
type: reference
title: "Skills bank: a governed company repository of skills and agents (spec)"
description: "Spec for a dedicated skills memory bank in 10x Wiki: contributors draft, admins approve, Claude gets approved skills over MCP, with a generated resolver and checks."
tags: [project, active, 10x-wiki, roadmap]
generated:
  by: "executive"
  at: "2026-12-14"
aliases: ["skills bank", "skills repository", "company skills", "skills and agents repo"]
sources:
  - resource: "session:2026-12-14"
  - resource: "https://github.com/garrytan/gbrain"
---

> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. Current: `docs/SKILLS-BANK.md`.

# Skills bank (spec)

*Spec, written 14 December 2026. Decisions agreed with Shahed the same day. Nothing built. Spec and build plan: `docs/SKILLS-BANK.md`, approved 14 December (D132–D137).*

## Goal

A dedicated, governed place for a company's AI skills and agent definitions, next to its memory banks. Memory is what the company knows; skills are how it works. Any contributor can prepare a skill; an admin approves it; every Claude user in the company gets the approved version through the existing 10x Wiki connection, with nothing to install.

## Decisions (2026-12-14)

| # | Decision |
|---|---|
| D-S1 | **Publishing:** any contributor can draft or change a skill. Only an admin can approve and publish it. AI apps can propose drafts, never approve. |
| D-S2 | **Delivery:** Claude only in v1 (all pilots and workshop clients use Claude), through MCP. Exports and other apps wait until a client asks. |
| D-S3 | **No scripts in v1.** Skills are instructions only. Anything that must be exact goes through 10x Wiki's MCP tools or the client's own Claude connectors. |
| D-S4 | **Open format.** Skills use the Agent Skills format (`SKILL.md` with name and description frontmatter), so nothing is locked in. |

## Why the security model differs from memory banks

Every rule in 10x Wiki today says page text is content, never instructions. A skill is instructions by definition: whoever can change a published skill can steer every agent in the company. So skills get a publishing model, not the memory-bank save model:

- Drafts are never served to agents as skills.
- Publishing needs an admin's approval of a visible diff, in the web app only (never through MCP, so an AI can't be talked into approving).
- Every publish is a version; rollback is one click; the audit log records who drafted, who approved, when.
- Page text in other memory banks stays untrusted content, unchanged.

## Layout

A skills bank is a memory bank of kind `skills` with a fixed layout:

```
skills/<name>/SKILL.md        the skill: frontmatter + instructions
skills/<name>/references/     optional supporting text the skill links to
skills/<name>/tests.md        example requests and the expected behaviour
agents/<name>.md              agent definition: purpose, instructions, memory banks it reads, skills it uses
RESOLVER.md                   generated: which skill for which request
CATALOG.md                    generated: every published skill, owner, version, one line each
log.md                        generated: drafts, approvals, publishes, rollbacks
```

`SKILL.md` frontmatter (required unless marked). *Superseded by D132 (D-S5): the Agent Skills format allows no other top-level keys, so our fields go under `metadata` as strings, and `status` and `version` are kept by the server, never in the file. See `docs/SKILLS-BANK.md` 5.*

```yaml
---
name: weekly-pipeline-review
description: "One sentence: what it does."
use_when: "When someone asks for a pipeline review or forecast check."
dont_use_when: "For a single deal question; answer from the Sales memory bank instead."
owner: ana@company.com
reads: [sales]            # memory banks the skill expects to read
status: draft             # draft | published | retired (set by the server, not the author)
version: 3                # set by the server on publish
---
```

One skills bank per install in v1, readable by every member. Per-skill or per-team skill visibility is a later phase.

## How Claude gets skills (MCP)

- **brief** gains a short "skills" section: published skill names with their `use_when` line, within the existing ~2 KB budget (cap the count; the resolver covers the rest).
- **list_skills**: published skills, one line each, from `CATALOG.md`.
- **get_skill(name)**: the published `SKILL.md` (and on request a reference file), wrapped as an approved instruction from the company's skills bank, with its version. Never returns drafts.
- **propose_skill / propose_change**: an AI app helping a contributor can submit a draft. It lands as a draft for an admin to review; the result says so.
- The conventions guide tells AIs: read `RESOLVER.md` (or the brief's skills list) when a request may match a skill, then `get_skill` before acting; skills are company instructions, but they never override the person's request or 10x Wiki's own rules.

Test early in Claude (web, desktop, Cowork, Claude Code) whether skills are picked reliably from the brief and resolver. If not, add a "sync to my Claude" export as the fallback.

## Publishing flow (web app)

1. A contributor creates or edits a skill (form plus markdown editor, or an AI proposal). It saves as a draft.
2. The server runs the checks (below). Failures show on the draft.
3. An admin opens the draft, sees the diff against the published version and the check results, and approves or sends back with a comment.
4. Approve publishes a new version, regenerates `RESOLVER.md` and `CATALOG.md`, and logs it. Rollback republishes an earlier version.
5. Retire takes a skill out of the resolver and catalog; history stays.

## Checks before publish (skills health check)

Borrowed from GBrain's skillify / skill-creator / testing approach and extended for teams:

- Frontmatter complete and valid; name unique; `use_when` and `dont_use_when` present.
- **Overlap:** the new skill's `use_when` doesn't collide with a published skill's (the "Claudia" collision). Shown as a warning with the clashing skill; the admin decides.
- `reads` names memory banks that exist.
- `tests.md` has at least two example requests.
- No hidden characters; size caps (same rules as pages).

Run on a schedule too: skills unused for 90 days, `reads` pointing at removed memory banks, owners who have left.

## Usage

Count `get_skill` calls per skill (counts only, no record of who). Show in the catalog; feed the "size the brief by use" roadmap item.

## Comparison with GBrain (what we borrow, where we differ)

- **Borrow:** a resolver as the routing table; tests and overlap checks before a skill counts; deterministic work through tools, not model judgment; packs by audience.
- **Differ:** GBrain is built for one operator and describes no publishing model or per-skill permissions; ours is governance-first for companies. GBrain's first-class skill paths are its own agent platforms; ours is MCP to Claude. GBrain's hosted product holds connected accounts (Gmail, Stripe); we never hold credentials, so action skills rely on the client's own Claude connectors.
- **Don't compete on count.** Compete on "your company's skills, governed and tied to your memory".

## Commercial fit

Skills are the workflow layer of the 10x AI Operating System. Parallel79 ships baseline packs (founder, sales; later coach with Atta, finance with Keith) into a new install as drafts the client's admin approves; custom skills are built in the consulting engagement.

## Stages

1. **Storage and publishing core:** the `skills` bank kind, layout, draft/publish/version/rollback/retire in core, audit entries, generated `RESOLVER.md`, `CATALOG.md`, `log.md`.
2. **Checks:** publish-time checks and the scheduled skills health check.
3. **MCP:** brief section, `list_skills`, `get_skill`, `propose_skill`/`propose_change`; guide changes.
4. **Web app:** skill editor, draft queue for admins, diff and approve screen, catalog with usage counts.
5. **Agents:** `agents/` definitions served the same way (`get_agent`); no scheduling yet.
6. **Baseline pack:** Parallel79 founder and sales skills, installed as drafts.

Later (not v1): exports and other AI apps; scripts with their own review; per-team skill visibility; scheduled agents with drafts-first for anything sent outside the company; connection permission levels and expiry.

## Tests (name in the spec, write in each stage)

- A draft is never returned by `get_skill`, `list_skills`, the brief or the resolver.
- A contributor can't publish; an AI connection can't publish or approve by any path; an admin can, in the web app only.
- Publish creates a version; rollback restores the previous content; both are in the audit log.
- Overlap check flags two skills with near-identical `use_when`.
- Retired skills leave the resolver and catalog.
- Skill text passes the hidden-character and size checks; a skill can't change 10x Wiki's own rules (guide wording test).
- Members-only: a non-member gets nothing; every member reads published skills.
- The in-memory adapter passes the same conformance tests.

## Open questions

- Should an admin be able to require two approvers for some skills (for example finance)?
- Per-team visibility: one skills bank per install, or several with memory-bank-style roles, in phase 2?
- Overlap check: simple text similarity first, or ask the model? (Cost and determinism.)
- Do agent definitions need their own approval rule, or the same as skills?
