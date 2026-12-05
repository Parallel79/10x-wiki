# Identity and sign-in (S2)

How a person signs in, where their tokens live, and how access is taken away. Spec sections 2.2 and 5.

## Who does what
| Part | Role | Code |
|---|---|---|
| Our Worker | OAuth server to every AI app. Issues and checks our own tokens. | `apps/worker/src/worker.ts`, using `@cloudflare/workers-oauth-provider` 1.4.0 |
| Cloudflare Access | Proves the person's email with a one-time code. Decides nothing else. | `packages/adapters/cloudflare-access` (implements the Identity interface) |
| Member registry | Decides who gets in. Unknown email gets nothing. One Durable Object per install: strongly consistent, never KV. | `packages/adapters/member-registry` |
| Core | Admits members at sign-in; re-checks membership on every request and refresh. | `packages/core/src/session.ts` |

## Sign-in, step by step
1. The AI app (Claude, ChatGPT) calls `/mcp` with no token and gets `401` pointing at `/.well-known/oauth-protected-resource/mcp`.
2. It registers itself: Claude with a Client ID Metadata Document, ChatGPT with dynamic registration at `/oauth/register`.
3. It opens `/authorize` in the browser. We show which app is asking and where access will go, and the person clicks **Continue**. The page cannot be framed, and the form only works in the browser that opened it.
4. We send the browser to Access with a one-time `state` and a PKCE challenge. Access emails a code; the person types it in.
5. Access sends the browser back to `/callback`. We swap the code for an id_token and verify it with `jose`: signature against Access's published keys, issuer, audience (our client id), expiry, RS256 only. Cloudflare's own example checks only the signature and expiry; we check all of these.
6. Core asks the member registry whether this email belongs to the install. If not, the person sees "*email* is not a member of this 10x Wiki" and the app gets `access_denied`. Nothing is stored.
7. Members get a grant, and the app gets an access token (one hour) and a refresh token.
8. Every `/mcp` request: the library checks the token, core rebuilds the person from the grant and re-checks membership with the registry, then the tool runs.

## Signing in to the web app (S5, D39)
The web app uses the same sign-in, through our own OAuth server, as a first-party client:
1. `/sign-in` → **Continue with email** → `/sign-in/start`. There is no consent page: it is the install's own app.
2. Access emails a code, as in steps 4 and 5 above, and comes back to the same `/callback`. Core admits members only. Anyone else sees "*email* isn't a member of this 10x Wiki" and gets no session.
3. `/sign-in/done` checks that this browser started the sign-in, then swaps the code for tokens on the server. The browser gets one cookie, `__Host-wiki` (HttpOnly, Secure, SameSite=Lax, 30 days). No token appears in any URL.
4. Every page: the access token is checked and refreshed when it is an hour old. Core re-checks membership with the registry.

A web session can't be used at `/mcp`, and an AI app's token can't be used in the web app. **Sign out** revokes the session's grant. Removing a member ends their web sessions along with their AI connections.

Access remembers a sign-in for 24 hours. So **Sign out** also ends the Access session: after revoking our grant, it sends the browser to the Access logout address, which comes back to `/signed-out`. **Sign in with another email** does the same, then starts a new sign-in. The next sign-in asks for an email and code again (D44).

## Who is a member
The member registry is the only source. The `INSTALL_ADMINS` secret seeds it once, as install admins, on an install that has never been seeded, when someone it lists first signs in. (Not on any sign-in attempt, so a typo in `INSTALL_ADMINS` can be corrected without locking in the wrong email.) After that `INSTALL_ADMINS` is ignored: changing it adds nobody, and someone removed from the registry cannot get back in through it, even if every member has been removed. While `INSTALL_ADMINS` is empty, nobody gets in and the install stays unseeded. Adding and removing members comes with the web app (S6).

## Where tokens are stored
Everything is in the install's own KV namespace `OAUTH_KV`, created by wrangler on first deploy, in the customer's account.

| Stored | How |
|---|---|
| Access tokens, refresh tokens, authorization codes | SHA-256 hash only. A token cannot be recovered from KV. |
| The person's identity (`props`: type, id, email) | AES-GCM encrypted with a key wrapped by the token itself. Only someone holding a valid token can decrypt it, including us. |
| Grant owner (KV key name) | SHA-256 of the email, not the email. |
| Grant metadata | `{ provider: "cloudflare-access" }`, client id, scopes. Not encrypted. |
| Registered app details (name, redirect addresses) | Plain. Public by nature. |
| Consent and sign-in transactions | Ten minutes, single use, bound to the browser by a `__Host-` cookie, encrypted. |
| Access's id_token and access token | Never stored. Used once at the callback, then dropped. |

A test (`stores no token, code or email in plain text`) reads every KV entry after a sign-in and fails if any key or value contains a token or the email.

**Lifetimes:** access token one hour; refresh tokens rotate on every use; a grant ends 30 days after sign-in however often it refreshes, and the person signs in again. Expired records are removed by KV's own expiry.

Logs record only the failed check (for example `{"event":"sign_in_refused","code":"not_a_member"}`), never tokens, emails or content (spec 7.1).

## How access is taken away
| Trigger | Effect |
|---|---|
| A person is removed from the member registry | Their next request is refused, and at that moment every grant they hold, in every AI app, is revoked with its tokens. A refresh attempt is refused too, and revokes that grant. Re-adding them does not revive old tokens; they sign in again. |
| An AI app disconnects (RFC 7009) | That token is revoked. Revocation endpoint: see `/.well-known/oauth-authorization-server`. |
| The app or admin calls `identity.revoke(principal)` | Every grant for the person ends. The web app's member admin (S6) uses this. |
| A grant reaches 30 days | It expires. |

KV is eventually consistent: a revoked token record can still be visible for up to about 60 seconds at other Cloudflare locations. Membership does not wait for that. Every request and refresh asks the member registry, a Durable Object, which is strongly consistent, so removal takes effect on the very next request even while KV still shows a valid session. A test proves this with a Worker whose revocation never reaches KV.

## Setting up an install (hand steps until S8)
In the Cloudflare dashboard, Zero Trust:
1. **Integrations → Identity providers → Add an identity provider → One-time PIN.** (Older dashboards: Settings → Authentication → Login methods.)
2. **Access controls → Applications → Create new application → SaaS applications → OpenID Connect (OIDC).** Name it `10x Wiki`.
   - Redirect URL: `https://<your-worker-address>/callback`. Add `http://localhost:8787/callback` too if you will run it locally.
   - Scopes: `openid`, `email`.
   - Turn on **PKCE**. Leave **Allow PKCE without Client Secret** off: the Worker sends the secret too.
   - Policy: **Allow**, include **Everyone**. Access then proves any email, and our member registry decides (spec 5). Including only named emails also works, but then every invite needs an Access edit too.
   - Login methods: turn off **Accept all available identity providers** and tick only **One-time PIN** (a new account may also list a "Cloudflare" login). Turning on **Apply instant authentication** skips the "choose a login method" screen.
   - Leave **Refresh tokens** off and **No additional OIDC flows** selected (the defaults).
   - Save, then copy the **Issuer** and **Client ID**. The dashboard (December 2026) hides the client secret on the create form, so open the app again and use **Reset secret** to see a new one; it is shown only until you leave the page.
3. From `apps/worker`, store them as Worker secrets (never in the repo):
   ```
   npx wrangler secret put ACCESS_ISSUER          # https://<team>.cloudflareaccess.com/cdn-cgi/access/sso/oidc/<client-id>
   npx wrangler secret put ACCESS_CLIENT_ID
   npx wrangler secret put ACCESS_CLIENT_SECRET
   npx wrangler secret put INSTALL_ADMINS         # your email; seeds the member registry once
   ```
   For local runs, put the same four in `apps/worker/.dev.vars` (ignored by git).
4. Until these are set, `/authorize` shows "Sign-in is not set up yet" naming what is missing.

## Connecting an AI app
Server address: `https://<your-worker-address>/mcp`.
- **Claude (web):** Settings → Connectors → Add custom connector → paste the address → Connect. Connectors added on the web also appear in the Claude phone app.
- **ChatGPT:** Settings → Apps & Connectors → Advanced → Developer mode on → Create → paste the address, authentication OAuth.
- Then ask the app to run the `whoami` tool.

## Gate A1 progress
Proven on the pilot install, 2026-12-04:
- Access accepts an "Everyone" policy with one-time PIN, so any email can prove itself.
- Access's id_token `aud` is the client id: our strict check passed.
- Claude web completes the flow, and `whoami` returns the signed-in email. The first sign-in seeded the registry from `INSTALL_ADMINS`.
- Found and fixed on the way: the consent page's `form-action 'self'` made Chrome block the redirect to Access after Continue. The page now also allows the identity provider and the client's redirect origin, and every test sign-in checks the redirect against the page's own policy.

**A1 accepted as passed by Shahed on 2026-12-04 (D27).** Not run yet, to do when convenient:
- Claude on a phone.
- ChatGPT.
- Revocation: disconnecting the connector ends access, and reconnecting asks for the email code again. The automated tests cover revocation against the real OAuth library.
