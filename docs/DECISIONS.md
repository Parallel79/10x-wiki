# Decisions

Newest last. Each entry: what, why, and what would change it.

## 2026-12-04 · S1 skeleton

### D1. npm workspaces, exact versions
npm workspaces, no pnpm or turbo. Every dependency pinned to an exact version.
**Why:** nothing extra to install for a customer's installer later; exact pins make an install reproducible.

### D2. Package layout follows spec 2.1
| Path | Layer | May import |
|---|---|---|
| `packages/interfaces` | Interfaces | nothing |
| `packages/core` | Core | `@10x-wiki/interfaces` |
| `packages/surfaces/mcp` | Surface | `@10x-wiki/core`, `@modelcontextprotocol/server`, `zod` |
| `packages/adapters/artifacts` | Adapter | `@10x-wiki/interfaces`, any vendor SDK |
| `apps/worker` | Host (not a layer) | anything |

The rules live in `layers.json`. `apps/worker` is the composition root for one install: it wires adapters into core and serves the surfaces over HTTP. It is the only place for Cloudflare runtime glue (the `agents` HTTP wrapper, bindings, Durable Object classes). Keep it thin.
The web app surface (`packages/surfaces/web`) and the in-memory adapter arrive in S5 and S3.

### D3. "Vendor SDK" means anything not on the layer's allow-list
`scripts/check-layers.mjs` uses allow-lists, not a block-list of known SDKs, so a new SDK cannot slip in under an unexpected name. For core this also rules out `node:*` and `cloudflare:*` modules, which keeps core runtime-neutral (Workers today, anything later).
The check covers source imports (static, `export … from`, dynamic `import()`, `require`), relative paths that leave the package, and `package.json` dependencies. Any workspace package not assigned to a layer fails the check.
It runs first in `npm run build`, `npm run deploy` and CI.
**Changing an allow-list is a decision: record it here.**

### D4. Surfaces may import exactly two protocol libraries (approved 2026-12-04)
Spec 2.1 said surfaces may depend on core only. The MCP surface cannot speak MCP without a protocol library, so surfaces may also import `@modelcontextprotocol/server` (the MCP project's SDK, not Cloudflare's) and `zod` (its schema language). Subpaths of those two packages count as the same package. These are the only exceptions; anything else fails the build, including `agents` (Cloudflare's, stays in `apps/worker`), `@modelcontextprotocol/sdk`, `@modelcontextprotocol/client`, `@10x-wiki/interfaces`, adapters, `node:*` and `cloudflare:*`.
Core gets no such exception: it imports neither protocol library nor any vendor SDK.
The only other allowance is the test runner (`vitest`) in `*.test.ts` files, which never ship.
Spec 2.1 updated to match. `scripts/test/check-layers.test.ts` fails if the surfaces allow-list in `layers.json` changes from exactly these entries.
**Status:** approved by Shahed, 2026-12-04.

### D5. MCP hosting: stateless `createMcpHandler`, Streamable HTTP at `/mcp`
Per current Cloudflare docs (checked 2026-12-04): `McpAgent` is deprecated and feature-frozen; `createMcpHandler` from `agents/mcp/server` with `@modelcontextprotocol/server` v2 is recommended. It builds a fresh server per request and needs no Durable Object. SSE is deprecated; only Streamable HTTP is served.
Stateful data belongs behind our interfaces (Durable Objects via adapters), keyed by principal, not by MCP session.

### D6. `ping` needs no principal and no sign-in (S1 only)
`core.ping(version)` touches no bundle, so it is exempt from design rule 11.1. In S1 the `/mcp` endpoint is open and serves only `ping`. S2 puts `/mcp` behind OAuth.

### D7. TypeScript 7.0.2; Vitest 4.1, not 5
TypeScript 7 (current stable) type-checks with `tsc -b` and project references. Vitest is held at 4.1.x because `@cloudflare/vitest-pool-workers` 0.23 requires Vitest 4, and S3/S4 will likely need tests inside the Workers runtime.

### D8. No account id or secrets in the repo
`wrangler.jsonc` has no `account_id`; wrangler deploys to the account you are logged in to. `.dev.vars*` and `.env` are ignored.

### D9. Deployed S1 Worker
Name `10x-wiki`, deployed 2026-12-04 to the logged-in account on workers.dev. It is public and unauthenticated until S2; it exposes only `ping`. Delete with `npx wrangler delete --name 10x-wiki` from `apps/worker` if not wanted.
