# Agent-led install: design

*Draft, 6 December 2026. Stage 1 of the agent-led install. Decisions are D77 to D84 in `docs/DECISIONS.md`.*

**Goal:** someone asks their AI agent to install 10x Wiki. The agent runs `npx 10x-wiki install` in a terminal on the person's computer. It hands each step that only a person can do back to them in plain words, and it ends with a green `npx 10x-wiki doctor` and Claude connected. No secret ever passes through the chat.

**What this doesn't change:** the installer page (D62) and `/setup` (D65) stay. The CLI is a third front end to the same Cloudflare adapter (`packages/adapters/cloudflare-api`), so all three make the same resources the same way.

## 1. Every install step today, and who can do it

Sources: `docs/INSTALL-NOTES.md`, `packages/adapters/cloudflare-api/src/install.ts`, `apps/worker/src/setup.ts`, `apps/worker/src/env.ts`.

**Who does each step:**
- **script:** the CLI can do it with no Cloudflare credential.
- **API:** the CLI can do it with a Cloudflare API token.
- **human:** only the person can do it. That covers making an account, verifying an email, paying, approving something in a browser, and adding the connector in an AI app.

| # | Step | Today (S8) | Who | How the CLI does it | Checked by |
|---|---|---|---|---|---|
| P1 | A Cloudflare account | by hand | **human** | Stops: "Make a free Cloudflare account at dash.cloudflare.com/sign-up and verify your email." | The token step (a token needs an account) |
| P1b | Verify the account's email | by hand | **human** | Part of P1. Cloudflare sends the email. | Same |
| P1c | Workers Paid (US$5/month) | by hand | **human** (payment) | Explains the cost, then stops with the plans link and waits. It polls `GET /accounts/{id}/subscriptions` (D64). If billing can't be read, the person confirms on the hand-off page. | API: `subscriptions` |
| A1 | Zero Trust sign-up (team name, Free plan, card not charged) | by hand | **human** (card) | Stops with the link and waits. It polls `GET /accounts/{id}/access/organizations`. | API: `access/organizations` |
| T1 | Make the API token from the pre-filled link | by hand | **human** (browser approval) | Opens the hand-off page. The page links to the pre-filled token form and takes the pasted token. | API: `GET /accounts` |
| T2 | Paste the token | installer page | **human** | Into the CLI's hidden prompt or the local hand-off page (section 4). Never into the chat. | — |
| — | Choose the account (if the token sees several) | installer page | **API** (+ human if several) | `--account <id>`, or a list on the hand-off page | API |
| — | Accept the monthly cost | not asked | **human** | A tick box on the hand-off page, or a y/N in a terminal (D81) | — |
| P2 | workers.dev name for the account | installer (from the account name) | **API** | `PUT /accounts/{id}/workers/subdomain` with `--subdomain`, or a random `wiki-xxxxxx`. It never uses the account name, which is often the person's email (D82). | API: `workers/subdomain` |
| P3 | Node 24 and the repo | gone (installer) | **script** | `npx` fetches the CLI. It needs Node 20 or later and nothing else. | `doctor` local check |
| P4 | `wrangler login` | gone | — | Not used. Wrangler's OAuth still has no Access scope (checked against wrangler 4.171 `login --scopes-list`), so one token is simpler. | — |
| W1a | KV namespace `<name>-oauth-kv` | installer | **API** | Found by title or created (`deploy()`) | API: script bindings |
| W1b | Upload the Worker with KV, 4 SQLite Durable Objects, Artifacts and assets | installer | **API** | `deploy()`: assets upload session, then a script upload with `exports`. Skipped if this version is already there. | API: script settings |
| W1c | Durable Objects | with W1b | **API** | Made by the script upload (`exports`, SQLite). Nothing separate. | `doctor`: the worker answers |
| W1d | Artifacts namespace `<name>` | with W1b | **API** | The binding names it. Artifacts makes a namespace the first time a repo is made in it (Artifacts docs, Namespaces), which the Worker does at the first bundle. | — |
| W2 | Wait for the deploy to spread | wait | **script** | Polls `/mcp` (401 with `resource_metadata`) for up to 90 s | `doctor`: public checks |
| W3 | The Worker address | from deploy | **API** | `https://<name>.<subdomain>.workers.dev` | state file |
| A2 | One-time PIN login method | `/setup` | **API** | Made if missing (`createSignIn`) | `doctor --deep`: methods |
| A3 | SaaS OIDC app: openid and email, our `/callback`, PKCE, secret required | `/setup` | **API** | `createSignIn` | `doctor --deep`: redirect, scopes, PKCE, secret |
| A4 | One-time PIN only, instant authentication | `/setup` | **API** | `createSignIn` | `doctor --deep`: methods, instant |
| A5 | Policy "anyone proves their email" | `/setup` | **API** | Made if missing | — |
| A6 | Client secret | `/setup` (from the create response) | **API** | Straight from the create response to the Worker secret (section 4) | `doctor`: provider |
| S1–S3 | `ACCESS_ISSUER`, `ACCESS_CLIENT_ID`, `ACCESS_CLIENT_SECRET` | `/setup` | **API** | `PUT …/secrets` (D78) | `doctor --deep`: secret names. `doctor`: `/authorize` isn't "not set up". |
| S4 | `INSTALL_ADMINS` (the first admin's email) | `/setup` | **API** | Once, from `--admin-email` or the hand-off page. Never overwritten. | `doctor --deep`: secret names |
| C1 | MCP and OAuth discovery answer | by hand (`smoke-mcp.mjs`) | **script** | `doctor` public checks | — |
| C4 | First sign-in: add the connector in Claude, enter the emailed code | by hand | **human** | Stops: "In Claude: Settings → Connectors → Add custom connector → paste `<connector URL>` → Connect, then type the code from your email." It waits until a sign-in grant appears in `OAUTH_KV` (key names only, `grant:` prefix; user ids there are hashes, never emails). | API: KV key list (install token) |
| C5 | `whoami` in Claude | by hand | **human** | Asked for at the end. The agent can't see Claude's answer. | The person |
| — | Delete the token afterwards | by hand | **human** | The summary links to the tokens page | — |

**What's left by hand: 5 steps for a brand-new account, 2 for an account that already has Workers Paid and Zero Trust.** The five are: account and email, Workers Paid, Zero Trust sign-up, making and pasting the token, and connecting Claude. The two are the token and connecting Claude. Accepting the cost is a tick on the same page as the token, not a separate stop.

## 2. The API token

### Permissions

One **install** token does the whole install. It's the D63 "install" token, unchanged. Permission keys are the ones Cloudflare's token-template page documents.

| Permission (dashboard name) | Key | Why | Without it |
|---|---|---|---|
| Access: Apps and Policies, **Edit** | `access` | Make the SaaS OIDC app and the policy | Sign-in can't be made |
| Access: Organizations, Identity Providers, and Groups, **Edit** | `access_acct` | Read the Zero Trust organization; make the One-time PIN method on a new account | Can't check Zero Trust or add the emailed code |
| Workers Scripts, **Edit** | `workers_scripts` | workers.dev name, upload, secrets, workers.dev route | Nothing deploys |
| Workers KV Storage, **Edit** | `workers_kv_storage` | Make `OAUTH_KV`; list `grant:` key names to see the first sign-in | No sessions store |
| Account Settings, **Read** | `account_settings` | List the accounts the token can act in | Can't find the account |
| Billing, **Read** | `billing` | See whether Workers Paid is on (D64) | The plan shows as "unknown" and the person confirms by hand. Optional, but it saves a question. |

**Not needed, and not asked for:** anything on zones or DNS, user details, Billing Edit, the broad "Zero Trust Edit" group, Workers Routes, R2, D1 or Pages.

**Unverified until the live test (D83):** whether uploading a Worker with an `artifacts` binding needs an Artifacts permission on an API token. Cloudflare's docs don't say. Wrangler's OAuth asks for `artifacts:write` by default, so wrangler deploys never showed it. If the first live install fails at "upload", the fix is adding Artifacts Edit to the install token, and I'll ask first, as you told me to.

**Two more tokens, each made only when needed:**
- **check** (D63, unchanged): all read only, for `doctor --deep`.
- **uninstall** (new, your choice 6 December): Workers Scripts Edit, Workers KV Storage Edit, both Access groups Edit, Account Settings Read, and **Artifacts Edit**, which is needed to delete the bundle repos and their namespace. Cloudflare's template page doesn't list a key for Artifacts. The link sends `{"key":"artifacts","type":"edit"}`, and Cloudflare drops keys it doesn't know without saying so. Before deleting anything, the CLI checks that each permission works. If Artifacts is missing it stops with "tick **Artifacts → Edit** on the token form" and deletes nothing (D80).

### The pre-filled link

Account-owned token template, documented at developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/:

```
https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=<url-encoded JSON>&name=<url-encoded name>
```

The JSON is `[{"key":"access","type":"edit"},…]`. The CLI and the hand-off page use `tokenTemplateLink("install" | "check" | "uninstall")`, so all three front ends share one definition. The person picks the account, presses **Review token**, then **Create token**, and copies it. The link can't pre-fill an expiry, so the hand-off page asks them to set **TTL → End date** to tomorrow. The summary links to the tokens page so they can delete it.

## 3. What Cloudflare's current docs say (checked 6 December 2026)

| Question | Answer | Source |
|---|---|---|
| Access SaaS (OIDC) app by API? | **Yes.** `POST /accounts/{id}/access/apps`, type `saas`. Accepts "Access: Apps and Policies Write". The client secret comes back in the create response (already used by `/setup`, D65; not yet seen live). | API reference, Access applications |
| One-time PIN by API? | **Yes.** `POST /accounts/{id}/access/identity_providers`, type `onetimepin`. Accepts "Access: Organizations, Identity Providers, and Groups Write". | API reference, Identity providers |
| Zero Trust organization by API? | **The endpoint exists** (`POST …/access/organizations`, no required fields). But the dashboard onboarding says a plan and payment details are "still needed" even for Free. Whether the API works on an account that never onboarded isn't documented. **Kept as a human step.** It's worth one try on the test account (D84). | API reference, Organizations; Cloudflare One setup page |
| KV by API or Wrangler? | **Yes**, both. Create, list keys (Read is enough), delete (also deletes the data). | API reference, KV namespaces |
| Durable Objects? | **Yes.** They come with the script upload (`exports`, SQLite). Deleting the script with `force=true` deletes the Durable Object namespaces it implements. The docs don't say in so many words that the stored data goes too. | API reference, Delete script |
| Artifacts by API or Wrangler? | **Yes, new since S8.** REST: namespaces (create, list, get, delete when empty), repos (create, list, get, delete), repo tokens. Wrangler 4.171 has `wrangler artifacts repos delete`. Permission: "Artifacts Read" or "Artifacts Edit". **Only on Workers Paid.** Billing started 19 November 2026: 10,000 operations and 1 GB a month included, then US$0.15 per 1,000 operations and US$0.50 per GB-month. | Artifacts REST API, Authentication, Pricing, Changelog |
| Workers Paid by API? | **No documented way.** The subscriptions API lists zone plans (`free`, `pro`, …), and no Workers Paid plan id. Upgrading stays in the dashboard, with the person paying. | API reference, Subscriptions; Workers pricing |
| Secrets by API? | **Yes.** `PUT …/workers/scripts/{name}/secrets`, which deploys a new version with the secret. Wrangler's `secret put` makes the same call. | API reference, Secrets |
| Can "Deploy to Cloudflare" cover any of it? | **Only the Worker, and not well.** The button provisions KV and Durable Objects, but Artifacts isn't on its list. It needs a **public** GitHub or GitLab repo (ours is private), and it clones that repo into the person's own Git account, so they'd need one. It can't make an Access app, and it asks for secrets in the dashboard, so the person would have to make the Access app and copy its client secret by hand. It covers W1 at best and none of A1–A6 or S1–S4. **Not used**, as in D62. | Deploy to Cloudflare buttons (modified 12 October 2026) |
| Wrangler login for Access? | **No.** Still no Access or Zero Trust scope. Wrangler now has `artifacts:write` and `billing:write` scopes, but neither helps with sign-in. | `wrangler login --scopes-list` (4.171.0) |

**Nothing here contradicts the plan.** One question was raised and you answered it: uninstall needs Artifacts Edit, which no current token has, so it gets its own token.

## 4. How secrets flow

There are only two secrets. **The Cloudflare API token** is made by the person. **The Access client secret** is made by Cloudflare. We generate no secret of our own: the OAuth library keeps grant data encrypted with keys derived from each token. The issuer and client ID aren't secret (OIDC publishes them), but they're stored as Worker secrets as before. The first admin's email is personal, not secret.

```
Person ──(browser)──► Cloudflare dashboard: Create token
   │ copies the token
   ├──► hidden terminal prompt (the person's own terminal), or
   └──► hand-off page http://127.0.0.1:<port>/<random> in the person's browser
            │ (form POST to the CLI on this machine only)
            ▼
        CLI process memory (Secret wrapper) ──► Authorization header ──► api.cloudflare.com
            │                                                          │
            │      ◄── create Access app response (client_secret) ─────┘
            └──► PUT …/secrets ACCESS_CLIENT_SECRET ──► Worker secret (Cloudflare)
        process exits: both values are gone
```

**Rules, and how the code enforces them:**
1. **Never in the chat.** The agent never asks for the token. The guide (`/install.md`) says so in its first rule. The CLI never accepts a token as a command-line argument, because the agent would type it and the chat would hold it. It reads `CLOUDFLARE_API_TOKEN` only if it's already in the environment the person set up. The guide forbids the agent from setting it.
2. **Never printed or logged.** Both secrets live in a `Secret` object whose `toString`, `toJSON` and `util.inspect` all print `[hidden]`. The raw value is read in two places only: the `CloudflareApi` constructor, and the body of the secrets call. Tests run a full install, a resume, a doctor and an uninstall against the fake API. They search every byte the CLI wrote (stdout, stderr, the state file, the hand-off page's answers) for the token and the client secret, and must find neither.
3. **Never on disk.** The state file (`~/.10x-wiki/<name>.json`, mode 0600) holds ids, the address, the client ID and issuer, what this install made, timings and the count of human steps. Before it writes, it checks that no known secret value appears in the JSON.
4. **Hand-off page safety.** It's bound to `127.0.0.1` only, with a random port and a random 128-bit path. It refuses any request whose `Host` isn't that address (DNS rebinding) or whose `Origin` isn't that page (cross-site). It sends `Cache-Control: no-store`, `Referrer-Policy: no-referrer` and a CSP that allows no scripts. It closes as soon as it has what it asked for, and after 30 minutes regardless.
5. **The client secret's life.** It comes in the response to "create app", goes into one `PUT …/secrets` request, and is dropped. If that PUT fails, the app is remade on the next run, because the secret can't be read back (A6).
6. **Re-running needs the token again.** The CLI keeps no token between runs, by design. The person keeps the Cloudflare tab open until the install ends. If they've closed it, **Roll** on the tokens page gives a new value for the same token.

## 5. The CLI (stage 2)

`npx 10x-wiki <command>`. Package `apps/cli`, named `10x-wiki`, bundled to one file with the packed release inside (the same `build-release.mjs` output the installer carries).

| Command | Does |
|---|---|
| `install [--name 10x-wiki] [--admin-email you@co] [--subdomain acme] [--account <id>] [--json] [--no-wait]` | The steps in section 1, in order. A step already done is skipped, checked against Cloudflare itself, not only the state file. |
| `doctor [--name] [--url] [--json] [--deep]` | Local checks (Node, reaching Cloudflare), then public checks with no token: `/mcp` asks for sign-in, OAuth discovery, sign-in set up (the `x-10x-wiki-setup` header on `/setup`, D79), and the Access issuer answering. With `--deep` and a read-only check token it also checks the account, the Worker, the secret names and the Access app (the same `inspectSignIn` as Admin → Health). One `next` field says what to do next and who does it. Exit 0 only when green. |
| `uninstall [--name] [--json]` | Shows what it will delete and warns to download a backup first (`<url>/admin/download`). Asks for an uninstall token and a typed confirmation, then deletes only what this install made. |

**Waiting at human steps.** The CLI prints the instruction (a `human` event with `--json`) and polls Cloudflare every 5 seconds until the step is done, for up to 30 minutes. It keeps the token in memory while it waits, so the person never pastes twice. The waiting record holds the process id. If that process has stopped, `doctor` says so and tells the agent to re-run, instead of sending the person to a dead page. With `--no-wait`, the steps done in Cloudflare (Zero Trust, Workers Paid) exit with code **20** instead of waiting, for agents that can't keep a process running. The re-run then needs the token again. The token page itself always waits, because only this process can receive the token.

**Exit codes:** 0 done (doctor: green); 1 failed; 2 bad arguments; 3 the person said no; 20 waiting for a person (`--no-wait`).

**`--json`:** one JSON object per line on stdout (`step`, `human`, `summary`, `error`). Human-readable text goes to stderr. `doctor --json` prints one object: `{ green, install, checks[], next }`.

**Idempotency, step by step:**
- Account: from `--account`, else the state file, else the only one.
- workers.dev name: skipped if the account has one.
- Worker: skipped if it's a 10x Wiki at this version. Redeployed if it's an older 10x Wiki, which is safe: secrets, KV and storage are kept. Refused if a Worker with that name isn't a 10x Wiki.
- Sign-in: skipped if the three secrets exist and the Access app with the stored client ID passes `inspectSignIn`. Otherwise it's made again, which is what Repair does.
- First admin: skipped if `INSTALL_ADMINS` exists.
- Connection: skipped if a `grant:` key exists.

**The summary** gives:
- the Worker URL and the connector URL (`<url>/mcp`);
- what was made, with ids;
- the monthly cost (section 6);
- the time taken and the number of human steps;
- what to do next: connect, run `whoami`, delete the token;
- how to uninstall.

**Uninstall** first reads everything it will delete, so a missing permission stops it with nothing deleted. Then it deletes, in this order:
1. the bundle repos in the Artifacts namespace. They go first because Artifacts is the permission most likely to be missing (D80).
2. the Access app;
3. the Worker (`force=true`, which takes its Durable Objects);
4. the KV namespace;
5. the now-empty Artifacts namespace;
6. the policy and the One-time PIN method, only if this install made them and no other Access app uses them;
7. the state file.

Anything already gone counts as done, so running it again finishes a removal that stopped half way. It leaves the account, Zero Trust, Workers Paid and the workers.dev name, and says how to cancel Workers Paid.

## 6. Monthly cost (what the summary says)

- **Workers Paid: US$5 a month** for the account, whatever it runs. It includes 10 million requests, 30 million CPU-ms, Durable Objects (1 million requests, 5 GB SQLite), KV (10 million reads, 1 million writes, 1 GB) and Artifacts (10,000 operations, 1 GB). A team of up to about 20 people stays inside these. Over that: Artifacts at US$0.15 per 1,000 operations and US$0.50 per GB-month, and Workers at US$0.30 per million requests.
- **Zero Trust Free: US$0** for up to 50 people. Each person who signs in uses a seat. From the 51st person, Zero Trust is paid (Pay-as-you-go, US$7 per user a month).

## 7. The agent guide (stage 3) and tests (stage 4)

- `docs/guide/install-with-your-agent.md`, served by the installer Worker as `/install.md`. It's written for an agent: prerequisites, the run → doctor → hand-off → resume loop, the exact words for each human step, and the rules.
- `docs/testing/agent-install.md`: a checklist and a log template. It passes when a fresh account reaches a green doctor and a working connection from Claude, with no secret ever shown in the chat. It records time taken, human steps, and every place the agent got stuck.

## 8. Open, for the live test on your test account

1. Does a script upload with an `artifacts` binding need an Artifacts permission on the token? (D83)
2. Does `POST …/access/organizations` work on an account that never onboarded? If yes, A1 could become an API step for accounts that already have a card on file (D84).
3. Is the client secret really in the create response? It's documented but not yet seen live (D65, D69).
4. Is the `artifacts` key accepted by the token-template link? (D80)
5. Where `npx 10x-wiki` is published from: npm under Parallel79, which is outward-facing and yours to approve (D77).
