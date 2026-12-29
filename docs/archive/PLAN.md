---
type: reference
title: "10x Wiki MVP: build plan"
description: "Gated build plan (run in Orca) for the 10x Wiki MVP on Cloudflare Artifacts, with kick-off prompts and the Drive adapter as the next phase."
tags: [project, active]
generated:
  by: "executive"
  at: "2026-12-04"
aliases: ["10x Wiki build plan"]
sources:
  - resource: "outputs/10x-brain/2026-12-04-10x-wiki-mvp-design-spec.md"
  - resource: "session:2026-12-04"
---

> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. The current process is `docs/SDLC.md`, and what is built is in `docs/SPEC.md`.

# 10x Wiki MVP: build plan

Spec: `2026-12-04-10x-wiki-mvp-design-spec.md`. Run in order. A failed gate stops the line.

## Before you start (you)
- Cloudflare account on Workers Paid.
- Claude and ChatGPT plans that allow custom connectors.
- Two or three test email addresses.
- New folder `~/src/10x-wiki`, with spec and plan in `docs/`.
- For the Drive checks: a Workspace domain, two users, two shared drives, a Google Cloud project.

## G0. Pilot check (no code)
Show the pilot updated mocks with browse, edit, history and members. Ask: "Is this enough that your brain doesn't need to be in Google Drive?" A hesitant yes is a no. Record the answer in `docs/PILOT.md`. If no, revisit before S4.

## S1. Skeleton
**Done when:** a deployed Worker answers an MCP `ping`; core, interfaces, adapters and surfaces are separate packages.
> Read docs/. Do S1 only. First check current Cloudflare docs for remote MCP servers, workers-oauth-provider, Durable Objects and Artifacts, and report anything that contradicts the spec. Then create a TypeScript workspace with packages matching spec section 2.1, a ping tool, and a check that fails the build if core imports a vendor SDK. No secrets in the repo.

## S2. Sign-in (gate A1)
**Done when:** `whoami` returns the right email from Claude web, Claude on a phone and ChatGPT; revocation works.
> Do S2 only. Implement the identity interface per spec section 5 with Cloudflare Access email code upstream and our Worker as the OAuth server. Use maintained libraries. Show how tokens are stored and revoked. Add tests for rejected, expired and unknown-user cases.

## S3. Interfaces, in-memory adapter, conformance suite
**Done when:** the suite passes on the in-memory adapter, including permissions and all-or-nothing changes. A short note shows how Drive would meet each operation.
> Do S3 only. Define the interfaces in spec 2.2 following the rules in 2.3. Build the in-memory adapter and the conformance suite. Write docs/DRIVE-FIT.md describing how a Google shared drive adapter would meet every operation, and flag any interface that assumes Git or server-owned permissions.

## S3d. Drive risk checks (throwaway, gates D1 to D3)
> In a separate spike folder, test against two real shared drives: two users with different access, a stale save, and a multi-page save killed halfway. Report results and any interface change they force. Do not merge this code.

## S4. Artifacts adapter and write path (gates A2, A3, A4, A7)
**Done when:** list, read, search, save, changes and undo work from Claude, and the same conformance suite passes.
> Do S4 only. Implement the Artifacts adapters per spec sections 5 and 6 and the tools in section 8. Measure memory, CPU, time and billed operations on a bundle of realistic size and tell me where it breaks. Test racing saves and a killed push.

## S5. Web app: read
**Done when:** a member browses and searches only their bundles on desktop and phone.
> Do S5 only. Build browse, search and page view per spec sections 7 and 7.1, calling core only. Show me mocks before building.

## S6. Web app: edit and administer (gate A9)
**Done when:** edit, history, undo, invite, roles and create bundle work; a conflicting save loses nothing.
> Do S6 only. Saves must use the same core path as the AI. The editor must round-trip frontmatter and links unchanged; add tests proving it.

## S7. Export (gate A5)
**Done when:** an admin downloads everything as a zip, a bundle restores from it into an empty install, and the app shows the last download date. No automatic backup.
> Do S7 only. Implement manual export per spec section 10, admins only, plus restoring a bundle from the zip. Test the restore.

## S8. Installer, doctor, updates (gate A6)
**Done when:** a non-technical person installs in under 20 minutes without help; the doctor explains failures in plain words; an update applies in one click.

## S9. Scheduled meeting filing (gate A8)
Separate connector address and allow-list per spec section 5.

## MVP done
Gates A1 to A9 pass and one pilot has used it for two weeks.

## Gate before a second install (B1)
Nightly zip to R2 per spec section 10 is running, and a bundle has been restored from one of those zips. No second install without it.

## Next phase, started immediately after: Google shared drive adapter
Drive storage, permissions, Google identity, search and setup guide. Done when the unchanged conformance suite passes on Drive. No other features in between.

## Dropped from the earlier plan
The Google Cloud and Python steps, and the kill test against Google's Drive MCP server. G0 is now the first gate.
