# Install notes: every manual step so far (input for S8)

> **Agent-led install (6 December 2026).** `npx 10x-wiki install` does the same steps from a terminal, so an AI agent can run it with the person handing over only the human steps. See `docs/AGENT-INSTALL.md` (the design, with every step below marked script, API or human) and D77–D84.

> **S8 status (5 December 2026).** The installer (D62) and `/setup` (D65) now do W1, W3, A2–A6 and S1–S4 through the Cloudflare API with one pasted token, and the doctor (Admin → Health, D66) checks the results in the list at the end. What stays by hand: P1 (an account), Workers Paid, A1 (Zero Trust sign-up), and making the token from our pre-filled link. P2 is done by the installer when the account has no workers.dev address. P3 and P4 are no longer needed. The tables below are kept as the record of the hand install.

What it took to stand up the pilot install by hand, December 2026, in the order it was done. S8's installer must do or remove each step, and the doctor must check each result. Gate A6 means a non-technical person does all of it in under 20 minutes without help.

`<account>`, `<team>`, `<worker-host>` and `<client-id>` stand for install-specific values. None of them, and no secret, belongs in the repo (D8).

## Prerequisites
| # | Step | Where | Notes for S8 |
|---|---|---|---|
| P1 | A Cloudflare account. | dash.cloudflare.com | Spec 5 says Workers Paid plan. The pilot account's Worker plan was not checked. SQLite Durable Objects and KV worked on deploy. The doctor should report the plan. |
| P2 | A workers.dev subdomain for the account (`<name>.workers.dev`). | Dashboard → Workers. Set once per account. | The pilot account already had one. A new account must choose one before the first deploy. It becomes part of every address below. |
| P3 | Node 24+ and the repo, then `npm install`. | Terminal | The installer should not need either. |
| P4 | `npx wrangler login` (browser OAuth). | Terminal → browser | Wrangler's default scopes cover Workers, KV and routes, but **not Access or Zero Trust** (`wrangler whoami` lists no Access scope). Steps A1 to A6 below therefore had to be done in the dashboard. |

## Worker
| # | Step | Where | Notes for S8 |
|---|---|---|---|
| W1 | `npm run deploy`: runs the layer check and type check, then `wrangler deploy` with `wrangler.jsonc` at the repo root (it was in `apps/worker` until Q1 of docs/archive/QUICK-INSTALL.md, D114). | Terminal | Wrangler creates the KV namespace (`10x-wiki-oauth-kv`, bound as `OAUTH_KV`) on first deploy, because the config gives no id, and reuses it after that. The Durable Object class `MemberRegistry` comes from wrangler's `exports` (SQLite), with no migration step. |
| W2 | Wait for the deploy to spread. | — | For a short while after a deploy, some requests were still answered by the previous version. Doctor checks right after a deploy should retry for up to about a minute before reporting failure. |
| W3 | Note the Worker address `https://<worker-host>`. | Deploy output | The OAuth issuer, the MCP address and the Access redirect URL all come from this origin (D17). A custom domain later changes the redirect URL in A3. |

## Cloudflare Access (Zero Trust)
| # | Step | Where | Notes for S8 |
|---|---|---|---|
| A1 | A Zero Trust organization (team name `<team>`, plan **Zero Trust Free**). | dash.cloudflare.com → Zero Trust | The pilot account already had one. A new account goes through Zero Trust onboarding: choose a team name, choose the Free plan, and possibly add a payment method even for Free (*verify*). This is the step most likely to stop a non-technical person. |
| A2 | Add the **One-time PIN** login method. | Zero Trust → Integrations → Identity providers → Add an identity provider → One-time PIN | The account also listed a **Cloudflare** login method that was already there. Leave it, but keep it off this app (A4). |
| A3 | Create the app: Access controls → Applications → Create new application → SaaS applications → **OpenID Connect (OIDC)** → name `10x Wiki`. | Zero Trust | Settings:<br>• **Scopes** `openid` and `email` only. The defaults also include `profile` and `groups`; remove them.<br>• **Redirect URL** `https://<worker-host>/callback`.<br>• **PKCE** on, **Allow PKCE without Client Secret** off.<br>• **Advanced settings** left at their defaults: access token 5 minutes, refresh tokens off, no additional OIDC flows. |
| A4 | Restrict the app's login methods. | Same form, Login methods | Turn off **Accept all available identity providers** and tick only **One-time PIN**. Turn on **Apply instant authentication**, which skips the "choose a login method" screen. |
| A5 | Create and attach the policy: **Allow**, Include **Everyone**, named `10x Wiki: anyone proves their email`. | Same form → Access policies → Create new policy | Everyone is deliberate. Access only proves the email, and our member registry decides who gets in (spec 5). |
| A6 | Save, then get the issuer, client ID and client secret. | The saved app | **Gotcha:** the create form shows the client secret masked, and it is "only visible immediately after creation", but saving does not show it. To get one, open the app and use **Reset secret**, confirm, and copy it before leaving the page. The previous secret stays valid for 1 hour after a reset.<br>Issuer format: `https://<team>.cloudflareaccess.com/cdn-cgi/access/sso/oidc/<client-id>`. The discovery document at `<issuer>/.well-known/openid-configuration` reports that issuer and RS256. |

## Secrets
| # | Step | Where | Notes for S8 |
|---|---|---|---|
| S1 | `npx wrangler secret put ACCESS_ISSUER` | Terminal, at the repo root | Each `secret put` creates a new version of the deployed Worker. |
| S2 | `npx wrangler secret put ACCESS_CLIENT_ID` | | |
| S3 | `npx wrangler secret put ACCESS_CLIENT_SECRET` | | Comes from A6. Keep it out of logs and the repo. |
| S4 | `npx wrangler secret put INSTALL_ADMINS` (the installer's email) | | Seeds the member registry once, at the first sign-in by someone it lists (D13). Until all four secrets are set, `/authorize` shows "Sign-in is not set up yet". |
| S5 | For local runs only: the same four values in `.dev.vars` at the repo root (ignored by git), plus `http://localhost:8787/callback` as a second redirect URL in A3. | | Not done for the pilot. |

## Checks run by hand (the doctor's first checks)
| # | Check | Pass |
|---|---|---|
| C1 | `node scripts/smoke-mcp.mjs https://<worker-host>/mcp` | `/mcp` without a token gives 401 with `resource_metadata` and `scope="wiki"`; the protected-resource and authorization-server metadata are served, with CIMD, dynamic registration and revocation advertised. |
| C2 | The connect flow up to Access, with a throwaway client: register a client, GET `/authorize`, approve the consent form. | The approval redirects to `<issuer>/authorization` with our client ID, our `/callback`, `openid email` and S256 PKCE, and Access answers with its login page. This proves the secrets are read. It leaves the throwaway client registered in KV; the doctor should use a fixed client name and remove it afterwards. |
| C3 | `npx wrangler secret list` | All four secret names are present. |
| C4 | A real sign-in: connect Claude, enter the emailed code, run `whoami`. | Gate A1. **Not yet done** for the pilot. The first real sign-in also checks that the id_token `aud` equals the client ID (see IDENTITY.md). |

## Connecting AI apps (each person, each app)
- **Claude (web):** Settings → Connectors → Add custom connector → `https://<worker-host>/mcp` → Connect → consent page → email code. Connectors added on the web also appear in the phone app.
- **ChatGPT:** Settings → Apps & Connectors → Advanced → Developer mode on → Create → the same address, authentication OAuth.

## What S8 has to solve
1. **Access permissions for the installer.** Wrangler's login cannot manage Access. The installer needs a Cloudflare credential with Access scopes: an API token the customer creates (itself a manual step), or an OAuth app of ours with those scopes. Decide in S8; this is the open question in spec 13.
2. **API calls that should replace A1 to A6** (*all to verify against current Cloudflare API docs in S8*):
   - Zero Trust organization: `POST /accounts/<account>/access/organizations`. **S8:** not created by us. Sign-up goes through Cloudflare's onboarding (team name, plan, card), so it stays a guided step; we only read it (`GET …/access/organizations`) to check it's done (D70).
   - One-time PIN: `POST /accounts/<account>/access/identity_providers` with type `onetimepin`.
   - Policy: `POST /accounts/<account>/access/policies`.
   - App: `POST /accounts/<account>/access/apps` with type `saas` and an OIDC `saas_app` (redirect URIs, scopes, PKCE), allowed identity providers and instant authentication. Check whether the create response returns the client secret, which would avoid the reset in A6. **S8:** the API reference lists `client_secret` in the create response; `/setup` uses it, and fails in plain words if it's ever missing. Not yet seen live (it needs a token, D69).
   - Secrets: Workers script secrets API, or `wrangler secret bulk`.
3. **Order matters.** The Worker address (W3) must exist before the Access app (A3) because of the redirect URL. The Access app must exist before the secrets (S1 to S3). `INSTALL_ADMINS` can be set at any time.
4. **Things the doctor should report in plain words:**
   - a missing secret;
   - the Access app's redirect URL not matching the Worker origin;
   - the "Cloudflare" or another login method left on the app;
   - `Allow PKCE without Client Secret` turned on;
   - the issuer's discovery document not loading;
   - an install that was never seeded with `INSTALL_ADMINS` empty.
5. **Updates** (spec 13, open): redeploying runs the member registry's in-place schema upgrade (D23). No manual step, but the doctor should confirm the registry answers after an update.

## S8: what the doctor checks now (D66)
| Item above | Check |
|---|---|
| A missing secret (C3) | Sign-in settings: all three present, the issuer an Access address, the client ID matching it. |
| Discovery not loading | Sign-in provider: `<issuer>/.well-known/openid-configuration` answers with this issuer. 404 means the app is gone; the fix is Repair sign-in. |
| Redirect URL, login methods, PKCE without secret, scopes | The deeper check with a read-only token: each one named, with Repair as the fix. |
| Never seeded / no admin | Member list: answers, and has at least one install admin. |
| Registry after an update | Member list (the same check). |
| Plan (P1) | Workers plan, in the deeper check (D64). |
| — | KV, Durable Objects, a storage test save, the last download, the version. |
