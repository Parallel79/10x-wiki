> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. What was done about each finding is in `docs/archive/FIX-PLAN.md`. Current: `docs/SPEC.md` and `docs/IDENTITY.md`.

# Security review: identity and access

*Reviewer: Claude (did not build this code). 7 December 2026. Code at `main` `bf8fe78`.*

**Scope:** the OAuth server, the Access upstream, token storage, expiry and revocation, KV staleness (D12), `INSTALL_ADMINS` (D13), session cookies, redirect URI checks, CSRF, consent screens, and whether a removed member truly loses access.

**Read first:** SPEC 5, 6, 7.1 and 11; DECISIONS D10–D19, D26, D31, D37, D39, D44–D45, D49–D52, D57, D60, D63–D65, D79; `docs/IDENTITY.md`.

**How:** I read the code, and the source of the pinned OAuth library (`@cloudflare/workers-oauth-provider` 1.4.0, read from a sibling worktree's `node_modules`, since this worktree has none installed). I ran nothing: no tests, no live install. Every finding comes from reading the code. Each one says how to confirm it.

## Summary

| # | Finding | Severity |
|---|---|---|
| 1 | Consent phishing gives an outsider a 30-day read/write grant the victim can't see or revoke | High |
| 2 | A re-invited email silently gets its old personal bundle back, with no audit entry | Medium |
| 3 | On a shared computer, the next person signs in as the last one (known, D45) | Medium |
| 4 | Removal can miss grants, and a re-invite revives them | Low |
| 5 | Anyone who can write `OAUTH_KV` can mint a session as any member | Low |
| 6 | The refresh callback approves every grant type except refresh, without checking | Low |
| 7 | A clone token outlives the removal of the admin who made it | Low |
| 8 | The email hash in KV key names can be reversed by guessing | Low |
| 9 | Anyone on the internet can make unlimited KV writes | Low |

No critical findings. The core design holds. Membership is checked against the Durable Object on every `/mcp` request, every web page and every refresh. Web and MCP tokens are kept apart. `INSTALL_ADMINS` can't re-seed. CSRF is handled. These are covered under "Checked and found fine" below.

---

## 1. Consent phishing gives an outsider a 30-day read/write grant the victim can't see or revoke

**Severity:** High. The consent page is the only control. Once it is passed, the victim has no means to undo it.

**Where:**
- `apps/worker/src/worker.ts:120-121`: open dynamic registration, and Client ID Metadata Documents from any domain.
- `apps/worker/src/pages.ts:55-75`: the consent page. Line 67 promises "Next you will confirm your email with a one-time code."
- `apps/worker/src/sessions.ts:30`: `countSessions` exists but nothing uses it. No page lists a person's AI connections, and nothing revokes just one.
- `packages/adapters/cloudflare-api/src/install.ts:100-135`: the Access app gets Access's default 24-hour session, with instant authentication.

**How an attacker exploits it:**
1. They register a client: `POST /oauth/register` with `client_name: "Claude"` and `redirect_uris: ["https://claude-connect.example/cb"]`. No authentication is needed. Or they host a CIMD document on a look-alike domain.
2. They send a member a link to `https://<install>/authorize?client_id=…&redirect_uri=…&code_challenge=…&scope=wiki offline_access&resource=…/mcp`, for example "reconnect your wiki to Claude". The link is on the real install's domain, so it looks right.
3. The member sees "Connect Claude to your 10x Wiki?" The page says "This app registered itself; its name is not verified. Access will be sent to claude-connect.example." The member clicks Continue.
4. If the member signed in to the web app or any connector in the last 24 hours, Access remembers them. Instant authentication skips the login screen, so no code is asked for, despite what line 67 promised. `/callback` admits the member and sends the code to the attacker.
5. The attacker exchanges the code with their own PKCE verifier. They now hold a refresh token that lasts 30 days. With it they can read, search and `save` in every bundle the member can access. That includes the member's personal bundle. It also lets them write poisoned pages that other members' AIs will later read.
6. The member can't see this connection anywhere, and can't end it. Signing out of the web app revokes only the web grant (`web.ts:328-331`). Only an install admin removing the member from the install ends it, and that also locks the member out.

**How to verify:** use a throwaway install on a separate account.
1. `curl -X POST https://<install>/oauth/register -H 'content-type: application/json' -d '{"client_name":"Claude","redirect_uris":["https://example.org/cb"],"token_endpoint_auth_method":"none"}'`.
2. Sign in to the web app, then open the `/authorize` link for that client within the hour. Note whether Access asks for a code. Behaviour within the 24-hour window is not verified: I took it from D39 and IDENTITY.md.
3. Copy `code` from the `example.org` address bar. Exchange it at `/oauth/token`, then call `list_bundles` on `/mcp`.
4. Look in the web app for any place that shows or ends this connection. There is none.

**Suggested fix (in order of value):**
1. **Connected apps page.** List the person's grants (`listUserGrants` on their hashed id), with client name, redirect host and date. Add a revoke button for each. An install admin's People page should be able to do the same for any member.
2. **Allowed redirect hosts per install.** Make it an install setting, defaulting to the AI vendors you support (Claude, ChatGPT). Refuse any other host at `/authorize` unless an install admin has added it, or at least show a strong warning on the consent page.
3. **Consent text.** Lead with the redirect host. Make the heading "Send access to *host*?" rather than the client's chosen name. Remove the line promising a one-time code, or set a short Access session (see finding 3) so the line is true.
4. If ChatGPT doesn't need dynamic registration (check the current docs), turn it off and rely on CIMD. CIMD at least shows a domain.

---

## 2. A re-invited email silently gets its old personal bundle back, with no audit entry

**Severity:** Medium.

**Where:**
- `packages/core/src/wiki.ts:477-494` (`ensurePersonal`). Line 492 calls `setRole(…, "admin")` directly, not through `audited()`.
- `packages/core/src/members.ts:258-268`. Removal deletes the person's roles but keeps their personal bundle (D37).

**How it happens:**
1. Alice (`alice@co`) has a personal bundle. Following D37, an install admin may also have granted others a role on it.
2. Alice leaves, and an admin removes her from the install. `removeMember(INSTALL)` deletes all her `bundle_roles`. The bundle stays, still with `owner = alice@co`.
3. Later an admin invites `alice@co` again. Perhaps it's a rehire, or a contractor given a recycled address, or a shared alias like `sales@co`.
4. On the first `list_bundles` or home page, `ensurePersonal` finds the old bundle with `owner === principal.id`. `roleFor` is null, so the "repair" branch gives Admin on it.
5. The new holder of the address reads everything the previous holder wrote. Nothing is written to the audit log. D37 and D49 say every grant on a personal bundle is recorded. The admin who invited them was never told this would happen.

**How to verify:** a core test on the in-memory adapters. Invite `a@x`, call `listBundles` as `a@x` (this creates the personal bundle), and save a page into it. Remove `a@x` from the install, then invite `a@x` again. Call `listBundles` as `a@x` and read the page. The read succeeds, and `auditLog` holds no `bundle_role` entry for it.

**Suggested fix:**
- When someone is removed from the install, mark their personal bundle as orphaned, for example by clearing `owner` in the bundle record or adding a `formerOwner` field. Then `ensurePersonal` makes a new bundle for a returning email.
- Giving the old bundle back should be a deliberate install-admin grant, which goes through `setBundleRole` and so is audited.
- Also route the crash-repair branch through `audited()`, or limit it to bundles created in the last few minutes.

---

## 3. On a shared computer, the next person signs in as the last one (known, D45)

**Severity:** Medium. It is recorded as open in D39 and D45, and repeated here because it is an access-control gap, not a cosmetic one.

**Where:**
- `apps/worker/src/worker.ts:199-206`: sign-out ends our grant only.
- `apps/worker/src/worker.ts:238`: "Sign in with another email" goes straight back to `/sign-in/start`.
- `packages/adapters/cloudflare-api/src/install.ts:100-135`: no `session_duration` is set, so Access keeps its 24-hour default.

**How it happens:**
1. Bob signs in on a shared or kiosk computer, then signs out.
2. Within 24 hours Carol presses Sign in, or connects an AI app in that browser.
3. Access still has Bob's session and instant authentication is on, so the flow returns as Bob with no code asked for. Carol now has Bob's web session, or an AI connection holding Bob's access. Pressing "Sign in with another email" does the same thing.

**How to verify:** on a test install, sign in, sign out, then press Sign in again. You land back in as the same person without being asked for a code. IDENTITY.md already says this.

**Suggested fix:** use one of D45's options. The cheapest to test is setting `session_duration` on the SaaS app to its minimum, then checking whether Access asks for the code again. Until it's fixed, the signed-out page should say plainly: "On a shared computer, close every browser window. Otherwise the next person may be signed in as you."

---

## 4. Removal can miss grants, and a re-invite revives them

**Severity:** Low. While someone is removed, no request of theirs succeeds, because membership is checked anyway. The exposure starts only if they are re-invited.

**Where:**
- `apps/worker/src/sessions.ts:15-28`: `endAllSessions` uses `listUserGrants`, which is a KV `list`.
- `packages/core/src/members.ts:267`: `.catch(() => null)` swallows any failure.
- `docs/IDENTITY.md`, "How access is taken away", says: "Re-adding them does not revive old tokens."

**How it happens:**
1. KV `list` is eventually consistent, so a grant written in the last ~60 seconds may not be listed. Any KV error during revocation is also ignored. Either way, a grant can survive removal.
2. The removed person makes no request (an unattended AI connection, or a stolen grant from finding 1). Their next request would revoke it in `core.authenticate`, but that request never comes.
3. An admin re-invites them, for example after a removal by mistake. The surviving refresh token works again, with no new sign-in. That contradicts IDENTITY.md.

**How to verify:** in `worker.test.ts`, stub `listUserGrants` to return an empty page, or make `revokeGrant` throw. Remove the member, invite them again, then refresh their old token. The refresh succeeds.

**Suggested fix:** keep a per-member **session epoch** (a random value) in the member registry. Put it in the grant props at `/callback`. `core.resume` then refuses props whose epoch doesn't match. Removal or "sign out everywhere" changes the epoch in the Durable Object, which takes effect at once, so it doesn't depend on KV `list`. Using the registry's member id as the grant user id (finding 8) gets part of the way, because a re-invite gets a new id.

---

## 5. Anyone who can write `OAUTH_KV` can mint a session as any member

**Severity:** Low. It needs Cloudflare account access, which is already highly privileged. But it widens what a narrow token can do, and D12's wording undersells it.

**Where:**
- `apps/worker/src/worker.ts:398`: the principal is stored only as grant props in KV.
- In the library, `/mcp` reads `token:<user>:<grant>:<sha256(token)>` and decrypts props with a key wrapped by the token itself (`oauth-provider.js` ~4612-4662). It never re-reads the grant, and nothing ties the props to anything outside KV.

**How an attacker exploits it:**
1. They hold any Cloudflare credential with Workers KV write on the account. The D63 install token and the D78 CLI token both have it.
2. They pick a token string `u:g:s` and wrap their own AES key with it. They encrypt the props `{type:"person", id:"ceo@co", email:"ceo@co"}` and write the `token:` record.
3. They call `/mcp` with `Bearer u:g:s`. The library accepts it, and `core.authenticate` asks the registry whether `ceo@co` is a member, which is true. They now act as the CEO. Access is never involved.

D12 is right that membership never comes from KV. But **who the caller is** comes only from KV.

**How to verify:** write a Worker test with this setup. Put a hand-built token record into the test `OAUTH_KV` for a seeded member, then call `/mcp`. Not run.

**Suggested fix:** the session epoch from finding 4 also fixes this, if it is a random secret held only in the Durable Object. A forged record can't contain it. At the least, state in SPEC 5 and IDENTITY.md that KV write access is the same as acting as any member. Keep tokens with KV Edit short-lived, as the 7-day expiry suggestion already does.

---

## 6. The refresh callback approves every grant type except refresh, without checking

**Severity:** Low. It is latent: safe today only because of library options that aren't set.

**Where:** `apps/worker/src/worker.ts:128-129`. `if (grantType !== "refresh_token") return;`

**How it could happen:** if someone later sets `allowTokenExchangeGrant` (RFC 8693) or `enterpriseManagedAuthorization`, the library calls this callback for those grants. The callback returns `undefined`, which means "allow", without checking membership. For example, a removed member's still-valid access token could be exchanged for a fresh one. Cross-client exchange is still refused unless the callback returns `allowCrossClientExchange: true`. I checked: neither option is set now, so this is not exploitable today.

**How to verify:** read the code. In the library, see `oauth-provider.js` ~3514 and ~4004.

**Suggested fix:** fail closed. Skip only for `authorization_code`, run `core.resume(props)` for every other grant type, and add a test that lists the allowed grant types.

---

## 7. A clone token outlives the removal of the admin who made it

**Severity:** Low.

**Where:**
- `packages/core/src/export.ts:51` and `:240-246`: an install admin makes a one-hour read token.
- `packages/adapters/artifacts/src/storage.ts:235-249`: it is made with `repo.createToken("read", …)`. Nothing records it or revokes it.

**How it happens:** an install admin about to be removed makes clone links for several bundles, personal ones included, and is then removed. For up to an hour they can still `git clone` the full history, including pages deleted or undone since. Removal can't stop it. The audit log shows the `clone_link` entries, so this is visible, not hidden.

**How to verify:** make a clone link, remove that admin from the install, then run the clone command. It succeeds until `expiresAt`.

**Suggested fix:** if Artifacts can revoke tokens, keep the token ids per member and revoke them on removal. If not, shorten `CLONE_SECONDS` (for example 10 minutes is enough to start a clone) and say on Admin → People that links already issued stay valid until they expire.

---

## 8. The email hash in KV key names can be reversed by guessing

**Severity:** Low.

**Where:** `apps/worker/src/sessions.ts:9-12`. The key is `sha256("10x-wiki:person:" + email)`, with no secret key.

**How it happens:** anyone who can list `OAUTH_KV` keys (the dashboard, any token with KV read, the CLI's install token per D79) can hash a list of company emails. They learn who has connected, how many grants each person has, when, and with which clients (grant metadata isn't encrypted). D16 says "no email in KV key names". That's true, but the hash of a known email is easy to compute, so it gives little protection.

**How to verify:** compute `sha256("10x-wiki:person:" + "<a member's email>")` and find it in `grant:<hash>:…` key names on a test install.

**Suggested fix:** use the registry's random member id as the grant user id. `/callback` has it after `admit`, and `endAllSessions` can look it up. This also helps finding 4.

---

## 9. Anyone on the internet can make unlimited KV writes

**Severity:** Low. The risk is cost and noise, not data.

**Where:**
- `apps/worker/src/worker.ts:120`: `/oauth/register` has no authentication, and registrations last 90 days by the library's default.
- `apps/worker/src/web.ts:115-137`: `GET /sign-in/start` writes an upstream transaction each time.
- `GET /authorize` writes a consent transaction each time.

**How it happens:** a script calls any of these in a loop. Each call is a KV write billed to the customer's account, and registered clients pile up. Workers Paid includes a monthly allowance and then charges per million writes.

**How to verify:** run 1,000 `POST /oauth/register` calls against a test install, then check the KV key count and the KV writes metric.

**Suggested fix:** add a Workers rate-limiting binding on these three paths, keyed on the client IP. Set `clientRegistrationTTL` shorter, such as 7 days, which is enough for a client that never finishes connecting. Keep a registration once a grant exists.

---

## Checked and found fine

**OAuth server and redirect URIs**
- Redirect URIs are matched exactly, except the port on loopback addresses (RFC 8252). Only `https` or loopback `http` are allowed. `javascript:` and `data:` are refused, and private-use schemes are off (library `validateRedirectUri`, `isValidRedirectUri`).
- PKCE is S256 only, and public clients must use it. The `plain` method is refused.
- Tokens are bound to `${origin}/mcp`, with one provider per origin (D17). The `/mcp` route checks the audience.
- Token exchange and JWT-bearer grants are off.

**Consent screen**
- It can't be framed: `frame-ancestors 'none'` and `X-Frame-Options: DENY`.
- `POST /authorize` is bound to the browser that loaded the page by a per-transaction `__Host-` cookie (SameSite=Lax, single use, 10 minutes). A cross-site POST carries no cookie and is refused. `afterConsent` has no Origin check, but that cookie covers it.
- Client name and redirect host are HTML-escaped. Approved scopes are limited to `scopesSupported`. Consent is never remembered.

**Access upstream** (`cloudflare-access/src/index.ts`)
- The upstream `state` is a single-use library transaction bound to the browser, with its own PKCE verifier. The token request sends the client secret.
- The id_token is checked for signature (RS256 only), issuer, audience = client id, `exp` and `iat`. Emails are lower-cased and format-checked.
- There's no `email_verified` check. That is acceptable because `/setup` allows One-time PIN only and Health flags any other login method. If a second identity provider is ever added, revisit this.

**Web sign-in** (`web.ts`)
- The code is exchanged on the server. `/sign-in/done` requires the `__Host-wiki-signin` cookie with a matching `state`, so a code or callback opened in another browser does nothing. That rules out login CSRF.
- `safeNext` refuses `//`, `/\` and control characters.
- The session cookie is `__Host-`, HttpOnly, Secure, SameSite=Lax. `workers.dev` is on the public suffix list, so other Workers can't set cookies on our host.

**Web and MCP kept apart.** Web grants carry `via:"web"`. `/mcp` refuses them (`worker.ts:160`), and the web app refuses tokens without it (`web.ts:323`). Both directions are tested.

**CSRF on web forms (D52)**
- Every state-changing route is POST-only, and anything else gets 405.
- Each POST needs a matching Origin (or `Sec-Fetch-Site: same-origin` when Origin is null) plus a per-session token, compared in constant time. The token never appears in a URL.
- Download everything and clone links are POSTs.
- `/setup` has its own SameSite=Strict double-submit cookie. Sign-out checks Origin.

**Expiry**
- Access tokens last 1 hour. Refresh tokens rotate, and a grant ends after 30 days (library defaults, confirmed: `DEFAULT_REFRESH_TOKEN_TTL = 720h`). Both are tested.
- The web cookie's `Max-Age` matches the grant.

**KV staleness (D12)**
- Every `/mcp` request (`worker.ts:161`), every web page (`worker.ts:299`) and every refresh (`worker.ts:131`) asks the member registry Durable Object. KV is never asked.
- Removal from a bundle is checked through `roleFor` on every operation, so it takes effect at once too.
- What KV lag still allows is a signed-out web cookie working for up to about a minute at another Cloudflare location. That is inherent and acceptable.

**`INSTALL_ADMINS` (D13)**
- Seeding happens inside the Durable Object, in a SQL transaction that rechecks the `seeded` row, and only for an email on the list whose owner has proven it. The flag is never cleared, and nothing deletes the `meta` row.
- `/setup` writes `INSTALL_ADMINS` only on a first setup. On an already seeded registry that write has no effect. Repair never touches it.
- Empty entries are filtered out. All six D13 tests exist.

**Removal from the install**
- It is recorded in the audit log before it happens, deletes every bundle role in one transaction, and revokes grants.
- The person's next request revokes again if anything was missed. Refresh is refused with `invalid_grant`, which makes the library revoke that grant.
- An install admin can't remove themselves, and the last admin can't be removed.

**Who can manage members.** Member admin is web-only and has no MCP tools. Core checks the install role or bundle-admin role on every call. A personal bundle's members are managed by install admins only.

**`/setup`.** It needs a token that can see this exact Worker on `workers.dev`, and fails closed for any other host. The token is never stored or echoed back.

**Other hostnames.** An origin other than the install's can't complete sign-in: Access sends people back only to the one registered `/callback`. The local screenshot entry (`dev-screens.ts`) is not imported by the deployed entry.

**Logs and storage.** Sign-in logs carry event codes only. Props are encrypted at rest and tokens are stored as hashes.

## Not verified, or not reviewed

- **Nothing was run.** I ran no tests or live checks. Each finding has a verification step, and the live ones should run on a separate test account.
- **Access's 24-hour session and instant authentication** skipping the code: taken from D39, D45 and IDENTITY.md, not observed by me. This matters for findings 1 and 3.
- **Preview URLs** (`<version>-10x-wiki.<sub>.workers.dev`): `preview_urls` isn't set in `wrangler.jsonc`. I believe Cloudflare doesn't generate preview URLs for Workers with Durable Objects, but I didn't check. If they exist, old versions would run against live data. Sign-in would still fail there (see "Other hostnames"), so the exposure is limited to unauthenticated routes such as `/setup`. Set `"preview_urls": false` explicitly to settle it.
- **Scheduled connections (SPEC 5, S9)** aren't built: no per-automation address, allow-list or `trigger` from the address. Every AI token currently carries the person's full role. Review when S9 lands.
- **Artifacts clone-token revocation:** I don't know whether Artifacts supports it (finding 7).
- **The installer Worker and the CLI's token handling** (D62, D77–D80) are outside this area, except where they write `INSTALL_ADMINS` or the Access app. Those parts are covered above.
