---
type: reference
title: "10x Brain MCP: Cloudflare Artifacts paper spike"
description: "Whether Cloudflare Artifacts can be an MVP storage backend beside Google Drive: reads, writes, sign-in, permissions, export, cost and tests."
tags: [project, active]
generated:
  by: "executive"
  at: "2026-12-04"
aliases: ["Artifacts spike"]
sources:
  - resource: "session:2026-12-04"
---

> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. Current: `docs/SPEC.md` sections 5 and 6.

# Cloudflare Artifacts paper spike

Paper only. Nothing here has been run.

## Verdict
Feasible on paper. The write path is simpler than Drive. Sign-in, permissions, search and export become ours.

## Decided 2026-12-04
- No hosting of customer data. Each customer runs the server in their own Cloudflare account.
- MVP supports two backends: Cloudflare Artifacts and a Google shared drive. One backend per installation (recommended).

**Later the same day:** the MVP narrowed to Artifacts only, with Drive immediately after. Scope and build order below are out of date; see the [current spec](./2026-12-04-10x-wiki-mvp-design-spec.md).

## Facts from sources
- Open beta since 2026-10-01. Workers Paid plan only.
- Billing: operations (create, push, pull, clone) 10,000 a month included, then $0.15 per 1,000. Storage 1 GB-month included, then $0.50.
- The Worker binding creates repos, mints repo-scoped tokens, and reads history and files. It cannot write. Writes are git pushes, e.g. isomorphic-git with an in-memory file system.
- Repo size limit conflicts: Cloudflare limits page says 10 GB; later third-party posts say 1 GB for repos created from 2026-09-29, 32 MB per file. Plan on 1 GB.
- Workers memory is 128 MB.

## Design
| Concern | Design |
|---|---|
| Bundle | One repo |
| Read | Binding (readTree, readFile) |
| Save | A per-bundle Durable Object serialises saves: shallow clone, apply pages, rebuild index and log, one commit, push |
| Stale save | Compare base revisions inside the Durable Object; a rejected push is also a refusal |
| Change record | The commit itself; actor, on_behalf_of, trigger and source_id as commit trailers |
| Undo | A new commit reverting the change; refused if later edits touch the same pages |
| Search | Our own index in Durable Object SQLite, rebuildable from the repo |
| Duplicate source | source_id lookup in the same index |

No lock records or half-written-save recovery are needed: a push lands whole or not at all (to be proven, test A3).

## Sign-in
Recommended: the server is always the OAuth server to the AI client, with the identity provider swappable.
- Drive install: Google upstream. The user's own Drive token enforces access.
- Artifacts install: Cloudflare Access as the identity provider (email one-time code).

Alternative: Access "Managed OAuth" in front of the Worker, with no OAuth code. Risk: anthropics/claude-ai-mcp issue 410 (June 2026, no recorded fix) reports claude.ai web and mobile failing against an Access Managed OAuth portal while Claude Code connects. Other recent write-ups report it working. Test before relying on it.

One user write-up says Cloudflare asks for payment details even on the Zero Trust free plan.

## Permissions (ours to get right)
- Members and roles per bundle (viewer, contributor, admin) held in the installation's own Durable Object, with a readable copy kept in an admin repo.
- Every call goes through the single authorise(principal, on_behalf_of, bundle, action) function. For Drive it asks Drive; for Artifacts it reads the member table.
- Repo tokens never leave the Worker, except a short-lived read token an admin asks for to export.
- A bug here exposes one person's bundle to another. It needs its own tests.
- New tools or an admin flow needed: invite, remove, change role, create bundle.

## Export and visibility
- Any git client can clone with a read token. That is the manual export.
- "A client's only copy" risk: beta service. MVP should offer a scheduled mirror outside Artifacts (GitHub repo or a zip to their Drive). A copy in the same Cloudflare account does not count.
- People cannot browse files without a viewer. The 10xwiki.com reader app would fill this, but if we host it and content passes through it, it breaks the no-hosting rule. It would need to ship inside the customer's install.

## What two backends costs
| Shared once | Built twice |
|---|---|
| Tools, page format, procedures, OAuth server, conformance tests | Identity provider, permission check, save, undo and change list, search, setup guide, test run |

Artifacts only: member administration, search index, export mirror.
Drive only: lock, change records, rollback of half-finished saves.

## Build order (recommended)
1. Shared core, interface sketched against both backends, sign-in proven in claude.ai and ChatGPT.
2. Early Drive risk tests (two users, stale save, kill mid-save).
3. Artifacts end to end first: shortest write path, proves the core.
4. Drive end to end, same conformance tests.

## Tests before committing
| # | Test | Pass |
|---|---|---|
| A1 | Sign in from Claude web, Claude phone and ChatGPT | All three connect |
| A2 | Worker clones, commits 5 pages, pushes, on a realistic bundle | Within memory and CPU limits, few seconds |
| A3 | Two saves race; push killed midway | One refused; no partial state |
| A4 | Non-member and viewer attempt read and write | Refused |
| A5 | Export by git clone; scheduled mirror | Full history readable outside Cloudflare |
| A6 | Non-technical person installs | Under 20 minutes, no help |

## Open
- Which realistic bundle size breaks the in-memory clone.
- How commits are billed in practice (operations per save).
- How an admin invites a member without touching the Cloudflare dashboard (Access policy and member table must agree).
- Whether a Drive install also needs Access (expected: no).

## Sources
- https://developers.cloudflare.com/artifacts/examples/isomorphic-git/
- https://developers.cloudflare.com/artifacts/platform/pricing/
- https://developers.cloudflare.com/artifacts/platform/limits/
- https://developers.cloudflare.com/artifacts/guides/authentication/
- https://developers.cloudflare.com/changelog/product/artifacts/
- https://tech.yahoo.com/computing/articles/cloudflare-ships-git-agents-artifacts-092740449.html
- https://dev.to/devopsdaily/a-repo-per-agent-what-cloudflare-artifacts-changes-about-git-3m5b
- https://github.com/anthropics/claude-ai-mcp/issues/410
- https://glama.ai/mcp/servers/Richard4224/cloudflare-email-mcp
