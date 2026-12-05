# 10x Wiki

A company brain the customer owns. Spec: `docs/SPEC.md`. Build plan: `docs/PLAN.md`. Decisions: `docs/DECISIONS.md`.

## Layout (spec 2.1)
```
packages/interfaces          storage, permissions, identity, search, coordination
packages/core                bundle rules; imports interfaces only
packages/adapters/artifacts  Cloudflare Artifacts (S4); adapters are the only layer with vendor SDKs
packages/adapters/cloudflare-access  sign-in through Cloudflare Access
packages/adapters/member-registry    members, in one Durable Object per install
packages/surfaces/mcp        MCP tools; core plus @modelcontextprotocol/server and zod only
apps/worker                  Cloudflare Worker that wires it all together
```
Import rules are in `layers.json` and enforced by `scripts/check-layers.mjs`.

## Commands
```
npm install
npm run build     # layer check, then type-check; fails if core imports a vendor SDK
npm test
npm run dev       # local Worker on http://localhost:8787/mcp
npm run deploy    # build, then deploy to your logged-in Cloudflare account
```
Sign-in setup, token storage and revocation: `docs/IDENTITY.md`. Every manual install step so far, for the installer (S8): `docs/INSTALL-NOTES.md`.
