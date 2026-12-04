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

### D6. `ping` needs no principal
`core.ping(version)` touches no bundle, so it is exempt from design rule 11.1. In S1 `/mcp` was open; from S2 it needs sign-in like every other tool (D15).

### D7. TypeScript 7.0.2; Vitest 4.1
TypeScript 7 (current stable) type-checks with `tsc -b` and project references. Vitest stays at 4.1.x. (S1's reason, `@cloudflare/vitest-pool-workers` needing Vitest 4, is gone: that package is deprecated, and its successor `@cloudflare/vitest-plugin` supports Vitest 4 and 5. Moving to 5 is optional.)

### D8. No account id or secrets in the repo
`wrangler.jsonc` has no `account_id`; wrangler deploys to the account you are logged in to. `.dev.vars*` and `.env` are ignored.

### D9. Deployed Worker
Name `10x-wiki`, on workers.dev in the logged-in account. From S2, `/mcp` needs sign-in. Delete with `npx wrangler delete --name 10x-wiki` from `apps/worker` if not wanted.

## 2026-12-04 · S2 sign-in

### D10. Identity interface shape
`signIn` is two calls, `signInUrl` and `completeSignIn`, because sign-in leaves for the provider and comes back. Also `principal(sessionRecord)`, `revoke(principal)` and `storageCredential(principal)`, as spec 2.2 lists. The Access adapter returns `null` for `storageCredential`; Drive will return the person's token.
`Principal` is `{ type: "person", id, email }`. For Access, `id` is the lower-cased email; core treats it as opaque.
`revoke` ends *our* sessions. The adapter cannot reach them, so the host hands it an `endSessions` function.

### D11. One Worker with `OAuthProvider`, not split roles
The library now recommends a separate authorization-server Worker and resource Worker joined by a service binding. One install is one Worker, so we use the combined `OAuthProvider`, which the library still fully supports. **Revisit if** the web app (S5) needs its own resource.

### D12. OAuth state in Workers KV; membership never from KV (approved 2026-12-04)
The OAuth library requires a KV namespace, `OAUTH_KV`. It lives in the customer's account, and wrangler creates it on first deploy, so no id is in the repo. Spec 5 now lists Workers KV.
KV is eventually consistent: a revoked grant can stay visible at other locations for about a minute. So every request and every token refresh also checks membership against a strongly consistent source, the member registry (D19). Removal takes effect on the next request even while KV still shows a valid session.
Test: `a removed member is refused on every request even while KV still holds a valid session` uses a Worker whose revocation never reaches KV, so the grant stays in KV, and shows that requests and refresh are refused anyway. Deleting core's membership check makes it fail (checked by mutation).
**Status:** approved by Shahed, 2026-12-04.

### D13. `isMember`, and `INSTALL_ADMINS` only seeds a new install (approved 2026-12-04)
`Permissions.isMember(principal)` stays, and spec 2.2 now lists it: it answers whether someone belongs to the install at all, before any bundle role.
The member registry is the only source of membership. `INSTALL_ADMINS` (a Worker secret; the installer is the first admin, spec 5) seeds the registry once, on an install that has never been seeded, and is ignored after that. Seeding happens when someone `INSTALL_ADMINS` lists first proves their email, not on any sign-in attempt, so a typo cannot lock in the wrong people. A `seeded` flag is set at that moment and never cleared. So:
- a removed admin cannot regain access through `INSTALL_ADMINS`, even if it still lists them;
- even when every member has been removed, `INSTALL_ADMINS` does not re-seed;
- changing `INSTALL_ADMINS` after seeding adds nobody;
- while `INSTALL_ADMINS` is empty, nobody gets in and the install stays unseeded.
Each has a test in `apps/worker/src/worker.test.ts` ("INSTALL_ADMINS only seeds a never-seeded install"). Making the registry re-seed fails three of them (checked by mutation).
This was a stopgap until S3; it now runs on the minimal registry of D19 instead of the secret, and S3 keeps the rule.
**Status:** approved by Shahed, 2026-12-04.

### D14. Membership is re-checked on every request and every refresh
Core's `authenticate` runs on every `/mcp` request; someone no longer a member is refused, and all their grants are revoked at once. Token refresh runs the same check and refuses with `invalid_grant`, which makes the library revoke that grant. Both read the registry (D19), not KV.

### D15. Scopes, consent and lifetimes
- One scope, `wiki`, required by `/mcp`; `offline_access` allowed. Roles (S3) do the real authorisation.
- A consent page on every connection, as MCP's guidance requires for dynamically registered clients. Remembered consent can come later.
- Access token one hour; refresh tokens rotate; grant 30 days fixed (library defaults). Scheduled meeting filing (S9) runs unattended and may need a sliding lifetime (`refreshTokenIdleTTL`); decide there.
- Both Client ID Metadata Documents (Claude, newer clients) and dynamic registration (ChatGPT, older clients) are on. CIMD needs the `global_fetch_strictly_public` compatibility flag.

### D16. No email in KV key names or logs
Grant user ids are SHA-256 of the email; the email exists only inside the encrypted grant props. Logs carry event names and failure codes only.

### D17. The OAuth issuer and resource come from the request's origin
One `OAuthProvider` per hostname, built on first request. A token issued on one hostname is never accepted on another (tested). This avoids an install-specific setting for the public URL. Cloudflare routes only our hostnames to the Worker, so the origin cannot be chosen by a caller.

### D18. Test runner for Worker tests: `@cloudflare/vitest-plugin`
`@cloudflare/vitest-pool-workers` is deprecated in favour of `@cloudflare/vitest-plugin` 1.10.3. Worker tests run inside workerd with a local `OAUTH_KV`, so the real OAuth library is tested end to end. The identity provider is faked there; the Access adapter has its own tests in Node with real signed tokens.

### D19. Minimal member registry in a Durable Object, pulled forward from S3 (chosen 2026-12-04)
To meet D12 and D13 in S2, membership moved from the `INSTALL_ADMINS` secret into one Durable Object per install with SQLite storage (`packages/adapters/member-registry`). A secret change is not strongly consistent: it ships as a new Worker version that reaches locations within seconds, not atomically.
- Holds members only (email, when and by whom added) and the `seeded` flag. `isMember` and the seeding run synchronously inside the object, so a check cannot interleave with a removal.
- `removeMember` exists for tests now and the web app's member admin (S6). There is no way to remove someone on a live install before S6.
- S3 grows this same object into the full registry (roles per bundle: `roleFor`, `setRole`, `listMembers`).
- Declared with wrangler's `exports` (`storage: "sqlite"`), not `migrations`; the two cannot be mixed and moving to `exports` is one-way, so starting there avoids a later migration.
- Cost: one Durable Object call per request, a few to tens of milliseconds depending on distance from the object.
