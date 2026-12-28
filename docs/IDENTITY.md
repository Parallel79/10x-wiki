# Identity and sign-in (S2)

How a person signs in, where their tokens live, and how access is taken away. Spec sections 2.2 and 5.

## Who does what
| Part | Role | Code |
|---|---|---|
| Our Worker | OAuth server to every AI app. Issues and checks our own tokens. | `apps/worker/src/worker.ts`, using `@cloudflare/workers-oauth-provider` 1.4.0 |
| Cloudflare Access | Proves the person's email with a one-time code, or with Google where an admin turned it on (D183). Decides nothing else. | `packages/adapters/cloudflare-access` (implements the Identity interface) |
| Member registry | Decides who gets in. Unknown email gets nothing. One Durable Object per install: strongly consistent, never KV. | `packages/adapters/member-registry` |
| Core | Admits members at sign-in; re-checks membership on every request and refresh. | `packages/core/src/session.ts` |

## Sign-in, step by step
1. The AI app (Claude, ChatGPT) calls `/mcp` with no token and gets `401` pointing at `/.well-known/oauth-protected-resource/mcp`.
2. It registers itself: Claude with a Client ID Metadata Document, ChatGPT with dynamic registration at `/oauth/register`.
3. It opens `/authorize` in the browser. If the address it wants access sent to (its redirect host) isn't on the install's allowed list (Admin → Settings; `claude.ai`, `claude.com` and `chatgpt.com` by default), the person sees "This app can't connect to this 10x Wiki" and nothing else happens (F4, D89). Otherwise we ask "Connect **host** to your 10x Wiki?", naming the host, with the app's chosen name marked as proving nothing, and the person clicks **Continue**. The page cannot be framed, and the form only works in the browser that opened it.
4. We send the browser to Access with a one-time `state` and a PKCE challenge. Access emails a code; the person types it in. With Google on, Access shows a page with both, and the person picks one. We never see which: either way we get a verified email.
5. Access sends the browser back to `/callback`. We swap the code for an id_token and verify it with `jose`: signature against Access's published keys, issuer, audience (our client id), expiry, RS256 only. Cloudflare's own example checks only the signature and expiry; we check all of these.
6. Core asks the member registry whether this email belongs to the install. If not, the person sees "*email* is not a member of this 10x Wiki" and the app gets `access_denied`. Nothing is stored.
7. Members choose what the app may reach (F3, D89): read every bundle they can read, or only some; change only the bundles they tick (their personal one is ticked). The choice goes back to `/authorize/reach` through a one-time, browser-bound step of the library (`beginUpstream`/`finishUpstream`), and the server recomputes it against the person's roles at that moment.
8. They get a grant, and the app gets an access token (one hour) and a refresh token. The grant's props hold the person, their session key, and the reach.
9. Every `/mcp` request: the library checks the token, core rebuilds the person from the grant, re-checks membership and the session key with the registry, and caps every role by the reach, then the tool runs.

## Signing in to the web app (S5, D39)
The web app uses the same sign-in, through our own OAuth server, as a first-party client:
1. `/sign-in` → **Continue** → `/sign-in/start`. There is no consent page: it is the install's own app.
2. Access proves the email, as in steps 4 and 5 above, and comes back to the same `/callback`. Core admits members only. Anyone else sees "*email* isn't a member of this 10x Wiki" and gets no session.
3. `/sign-in/done` checks that this browser started the sign-in, then swaps the code for tokens on the server. The browser gets one cookie, `__Host-wiki` (HttpOnly, Secure, SameSite=Lax, 30 days). No token appears in any URL.
4. Every page: the access token is checked and refreshed when it is an hour old. Core re-checks membership with the registry.

A web session can't be used at `/mcp`, and an AI app's token can't be used in the web app. **Sign out** revokes the session's grant, then ends Access's own session (below). Removing a member ends their web sessions along with their AI connections. A web session has no reach: the web app acts with the person's own roles.

## Session keys (F12, D89)
Each member has a random session key (256 bits) in the member registry. Every grant carries it, and every request and refresh compares it with the registry's, in constant time. So:
- **Removing someone** deletes their row and key. Inviting them again makes a new member id and key: no old grant comes back, even one KV never revoked.
- **Sign out everywhere** (account menu → Connected apps, or an install admin from People → Apps) replaces the key, then revokes the grants. Any grant the revocation missed is refused anyway.
- **Forged or copied props** are refused unless they hold the current key.

Grants are kept under the member id (the registry's), not a hash of the email. Grants made before this change carry no key, so everyone signs in once after the update.

## Connected apps (F4, D89)
Account menu → **Connected apps** lists the person's grants, AI apps and web sign-ins, with the host, the name the app chose, dates and reach. They can end one, or sign out everywhere. An install admin sees and ends anyone's from Admin → People → **Apps**. Grant metadata (not encrypted) holds `{ provider, kind, reach }`; reach is bundle ids, never content.

Access remembers a sign-in for 24 hours, so signing in again without having signed out may not ask for a new code.

## Signing out of Access too (D184)
Sign out, "Sign in with another email", and signing yourself out everywhere:
1. Our own session ends first: the grant is revoked and the cookie cleared. Nothing after this can undo it.
2. The browser gets a page, **Signing you out…**, that moves on by itself to `https://<team>.cloudflareaccess.com/cdn-cgi/access/logout`. It sets `__Host-wiki-signout` (HttpOnly, Secure, SameSite=Lax, 10 minutes), which holds a random `state`. "Sign in with another email" starts here, at `/sign-in/another`; signing out everywhere at `/signing-out`.
3. Access clears its session and goes to `returnTo`. It accepts only addresses it manages (D45), so that is our own authorization address on the team domain, with `prompt=none`.
4. Access comes back to `/callback` with our `state`. If it matches the cookie, this is a sign-out: the OAuth library never sees it, and a code in it is dropped, not exchanged.

| Access answers | Meaning | The person sees |
|---|---|---|
| `login_required` | Nobody is signed in | "You're signed out", or Access's sign-in page for "another email" |
| `interaction_required` | It still remembers someone, for another app or login method | "Cloudflare may still remember you in this browser" |
| Anything else, a code included | Unknown, or still signed in | The same |

Access's docs don't mention `prompt=none`, which is standard OpenID Connect. If it stops working, sign-out still ends our session: manual check 26.1 tries it before each release. The log line `provider_sign_out_unconfirmed` counts sign-outs that weren't confirmed.

## Who is a member
The member registry is the only source. The `INSTALL_ADMINS` secret seeds it once, as install admins, on an install that has never been seeded, when someone it lists first signs in. (Not on any sign-in attempt, so a typo in `INSTALL_ADMINS` can be corrected without locking in the wrong email.) After that `INSTALL_ADMINS` is ignored: changing it adds nobody, and someone removed from the registry cannot get back in through it, even if every member has been removed. While `INSTALL_ADMINS` is empty, nobody gets in and the install stays unseeded. Adding and removing members comes with the web app (S6).

## Where tokens are stored
Everything is in the install's own KV namespace `OAUTH_KV`, created by wrangler on first deploy, in the customer's account.

| Stored | How |
|---|---|
| Access tokens, refresh tokens, authorization codes | SHA-256 hash only. A token cannot be recovered from KV. |
| The person's identity (`props`: type, id, email) | AES-GCM encrypted with a key wrapped by the token itself. Only someone holding a valid token can decrypt it, including us. |
| Grant owner (KV key name) | The member id from the registry, not the email. |
| Grant metadata | `{ provider, kind: "app" \| "web", reach }`, client id, scopes. Not encrypted. Reach is bundle ids. |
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
| The app or admin calls `identity.revoke(principal)` | Every grant for the person ends. Removal calls it before taking the member out. |
| The person, or an install admin, signs out everywhere | A new session key, then every grant revoked. A grant KV still shows is refused by its key. |
| The person, or an install admin, disconnects one app | That grant is revoked. |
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
   - Login methods: turn off **Accept all available identity providers** and tick only **One-time PIN** (a new account may also list a "Cloudflare" login). Turning on **Apply instant authentication** skips the "choose a login method" screen. Cloudflare allows it only with a single method.
   - Leave **Refresh tokens** off and **No additional OIDC flows** selected (the defaults).
   - Save, then copy the **Issuer** and **Client ID**. The dashboard (December 2026) hides the client secret on the create form, so open the app again and use **Reset secret** to see a new one; it is shown only until you leave the page.
3. From `apps/worker`, store them as Worker secrets (never in the repo):
   ```
   npx wrangler secret put ACCESS_ISSUER          # https://<team>.cloudflareaccess.com/cdn-cgi/access/sso/oidc/<client-id>
   npx wrangler secret put ACCESS_CLIENT_ID
   npx wrangler secret put ACCESS_CLIENT_SECRET
   npx wrangler secret put INSTALL_ADMINS         # your email; seeds the member registry once
   ```
   For local runs, put the same four in `.dev.vars` at the repo root, beside `wrangler.jsonc` (ignored by git).
4. Until these are set, `/authorize` shows "Sign-in is not set up yet" naming what is missing.

## Google beside the emailed code (optional, D183)
Set up by hand: the guide page [Let people sign in with Google](guide/install/sign-in-with-google.md). What matters here:
- Cloudflare's plain **Google** provider, asking for `openid email profile`. Not **Google Workspace**, which can also read groups.
- The Google client's audience is **Internal**, so Google refuses accounts outside the company. We can't read that setting. With External, someone who left could keep a personal Google account under their old work address, and stay a member until removed.
- The emailed code stays ticked: guests need it, and it is the way in if Google's setup breaks.
- **Instant authentication** is off with Google on. Cloudflare's page then comes first, which our consent page's `form-action` allows; a redirect straight to Google it wouldn't.
- Membership matches the email Access passes on: the Google account's main address, never an alias. Nothing else about sign-in, sessions or removal changes.
- `inspectSignIn` (Health's deeper check and `doctor --deep`) and `createSignIn` (setup, Repair and the command-line installer) hold the rules, in `packages/adapters/cloudflare-api/src/install.ts`.

## Connecting an AI app
Server address: `https://<your-worker-address>/mcp`.
- **Claude (web):** Settings → Connectors → Add custom connector → paste the address → Connect. Connectors added on the web also appear in the Claude phone app.
- **ChatGPT:** Settings → Apps & Connectors → Advanced → Developer mode on → Create → paste the address, authentication OAuth.
- **Other apps:** an install admin allows the app's redirect host first (Admin → Settings). Claude Code and other local apps need `localhost`.
- Then ask the app to run the `whoami` tool.

## Gate A1 progress
Proven on the pilot install, 2026-12-04:
- Access accepts an "Everyone" policy with one-time PIN, so any email can prove itself.
- Access's id_token `aud` is the client id: our strict check passed.
- Claude web completes the flow, and `whoami` returns the signed-in email. The first sign-in seeded the registry from `INSTALL_ADMINS`.
- Found and fixed on the way: the consent page's `form-action 'self'` made Chrome block the redirect to Access after Continue. The page now also allows the identity provider and the client's redirect origin, and every test sign-in checks the redirect against the page's own policy.
- Since D179, Connect and Cancel send a web address back through our own page ("Connected to *address*"), which moves on by itself with a link as well. Chrome holds every redirect after a form to its `form-action`, so a 302 broke for an app whose address redirects again (`www.cursor.com` answers 308 to `cursor.com`). A native app's private-use address, such as Obsidian's, still gets the 302.

**A1 accepted as passed by Shahed on 2026-12-04 (D27).** Not run yet, to do when convenient:
- Claude on a phone.
- ChatGPT.
- Revocation: disconnecting the connector ends access, and reconnecting asks for sign-in again. The automated tests cover revocation against the real OAuth library.
