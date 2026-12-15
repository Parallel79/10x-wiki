<div align="center">

# 10x Wiki

**A company brain you own.**

One shared memory your team's AI can read and write, stored as plain Markdown files in your own Cloudflare account.

[![License: AGPL-3.0](https://img.shields.io/github/license/Parallel79/10x-wiki)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/Parallel79/10x-wiki?include_prereleases&sort=semver)](https://github.com/Parallel79/10x-wiki/releases)
[![CI](https://github.com/Parallel79/10x-wiki/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Parallel79/10x-wiki/actions/workflows/ci.yml)

[Website](https://10xwiki.com/) · [Docs](docs/guide/index.md) · [Apply for the pilot](https://tally.so/r/peK79q)

</div>

<!-- TODO: hero screenshot or short GIF of the web app (a memory bank, a page, its history).
     None exists in the repo or on 10xwiki.com yet. Do not use a mock-up. -->

> **Status: private beta.** Releases are pilot pre-releases. Storage (Cloudflare Artifacts) is in beta. Backups are manual: an admin presses **Download everything** and keeps the zip.
>
> We never host your data or hold your keys.

## Yes, there are a lot of memory banks. Here is what makes this one different.

- **Runs in your own cloud, not ours.** Your Cloudflare account, your bill, your data.
- **One install for the whole company.** Not one per person, not one per tool.
- **Anyone on your team can read and edit it.** In a web app. No programming.
- **Control who sees what.** Roles per memory bank: viewer, contributor, admin.
- **Every change visible and undoable.** Who, when, why, and whether it came from a person or an AI.
- **No rent.** No per-seat or per-token fees to us. You pay Cloudflare directly, from US$5 a month.

It also does the basics: plain Markdown files, and any AI app that speaks MCP.

Designed for teams, not tinkerers.

## How it works

1. **Set up.** One person installs it in your company's Cloudflare account and invites the team.
2. **Connect your AI.** Each person adds your 10x Wiki's `/mcp` address to their AI app and signs in with their work email.
3. **Read and correct it.** Your AI files decisions, meetings and notes into memory banks. People read, edit and undo in the web app.

## Quick start

You need a Cloudflare account on **Workers Paid** (from US$5 a month) and a GitHub account. See [What it costs](docs/guide/start-here/what-it-costs.md).

1. **Fork** this repository. Keep **Copy the `stable` branch only** ticked: `stable` holds released versions only.
2. In Cloudflare: **Workers & Pages** → **Create** → **Import a repository** → your fork. Keep the build command `npm run build` and the deploy command `npx wrangler deploy`. Turn **Preview builds** off. Press **Deploy**.
3. Open your new `workers.dev` address and follow **Set up sign-in** (`/setup`). You become the first admin.
4. Connect your AI: add a custom connector with your address ending in `/mcp`. Steps for [Claude](docs/guide/connect/claude.md), [ChatGPT](docs/guide/connect/chatgpt.md) and [other apps](docs/guide/connect/other-mcp-clients.md).
5. To update later, press **Sync fork** on GitHub. Cloudflare rebuilds by itself.

Every step, and what to do when a build fails: [Install from GitHub](docs/guide/install/install-from-github.md).

> Moving an install you already have? Connect its existing Worker to your fork. Never delete the Worker: it holds the member list.

**Just looking?** Run the web app on your laptop with sample data and a fake sign-in. Needs Node.js 24.

```sh
git clone https://github.com/Parallel79/10x-wiki.git && cd 10x-wiki
npm ci && npm run build
npx wrangler dev -c wrangler.screens.jsonc --port 8799
```

Open `http://localhost:8799/__dev/seed`, then `/sign-in` and pick a sample person.

## Features

What ships today:

| Area | What you get |
|---|---|
| Memory banks | One per subject, such as "Sales playbook". Pages (the wiki) plus sources (the notes and transcripts they came from). A personal memory bank for every member, hidden from other members. |
| Web app | Browse, search, read, edit, create and delete pages. History and undo. Works on a phone. |
| Your AI | MCP tools: `brief`, `list_bundles`, `search`, `search_sources`, `read`, `save`, `changes`, `undo`, `health_check`, `get_guide`, `list_skills`, `get_skill`, `get_agent`, `propose_skill`, `whoami`, `ping`. Your AI acts as you and never does more than your role allows. |
| Access | Install roles (member, admin) and memory bank roles (viewer, contributor, admin). Choose which memory banks each AI app may read or change. |
| Sign-in | One-time code by email through Cloudflare Access. No passwords. Brand the sign-in page. |
| Records | History per memory bank and page. An audit log of invites, roles, downloads and restores. |
| Your copy | Download everything as a zip. Clone a memory bank with git. Restore from a zip. |
| Health | Admin health page, and a health check that finds stale or broken pages. |
| Obsidian | Two-way sync plugin, in its own repo: [10x-wiki-obsidian](https://github.com/Parallel79/10x-wiki-obsidian). |

Checked end to end: Claude on the web. Claude desktop and phone, ChatGPT and other MCP apps should work but are not yet verified. Full numbers: [Limits](docs/guide/limits.md).

## Roadmap

**Not built yet.** No dates. Details: [Coming later](docs/guide/coming-later.md).

- Nightly backup to storage you control
- Scheduled meeting filing
- One-click update from the Health page
- A hosted installer page
- Google Drive as storage
- Renaming, moving and comparing pages on the web; comments
- Renaming or deleting a memory bank
- Erasing something from history for good

## Contributing

Help build a company brain that companies actually own. The core is small, typed and tested, and the user guide is written for non-technical people, so docs help counts as much as code.

**Set up a dev environment** (Node.js 24):

```sh
npm ci
npm run build   # layer check, then type-check; fails if core imports a vendor SDK
npm test
npx wrangler dev -c wrangler.screens.jsonc --port 8799   # local web app, fake sign-in
```

**Where to start:**

- Issues labelled [good first issue](https://github.com/Parallel79/10x-wiki/labels/good%20first%20issue), or any open [issue](https://github.com/Parallel79/10x-wiki/issues).
- Something unclear in the [user guide](docs/guide/index.md)? A docs fix is a good first PR.
- Questions and ideas: open an [issue](https://github.com/Parallel79/10x-wiki/issues/new).

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Contributions need a signed [Contributor Licence Agreement](CLA.md). Security reports go through [SECURITY.md](SECURITY.md), never a public issue.

<details>
<summary>Architecture</summary>

```
packages/interfaces          storage, permissions, identity, search, coordination
packages/core                bundle rules; imports interfaces only
packages/brand               name, logo and licence strings; a fork replaces this folder
packages/adapters/*          Cloudflare Artifacts, Access, Durable Objects and more;
                             the only layer with vendor SDKs
packages/surfaces/mcp        MCP tools
packages/surfaces/web        web app
packages/surfaces/sync       sync API for the Obsidian plugin
apps/worker                  the Cloudflare Worker that wires it all together
```

Import rules live in `layers.json` and are enforced by `scripts/check-layers.mjs`. Design: [SPEC](docs/SPEC.md), [PLAN](docs/PLAN.md), [DECISIONS](docs/DECISIONS.md). Sign-in and tokens: [IDENTITY](docs/IDENTITY.md).

Other commands:

```sh
npm run dev       # local Worker on http://localhost:8787/mcp
npm run deploy    # build, then deploy to your logged-in Cloudflare account
```

</details>

## License

10x Wiki Community Edition is open source (AGPLv3), licensed under [AGPL-3.0-only](LICENSE). Anyone may use it at no charge, companies included, on the AGPL's terms.

A one-time [commercial licence](COMMERCIAL-LICENSE.md) is available for anyone who cannot meet the AGPL's terms, or who wants the commercial build. It is not a subscription. See [pricing](https://10xwiki.com/#funded) on the website.

The name and logo are not part of either licence: see [TRADEMARKS.md](TRADEMARKS.md). Third-party notices: [NOTICE](NOTICE).

<details>
<summary>Running a modified version for other people</summary>

The AGPL requires you to offer them your source. Set the Worker variable `SOURCE_URL` to the URL of your source tree: the page where `LICENSE`, `NOTICE` and `COMMERCIAL-LICENSE.md` sit beside each other. When `SOURCE_URL` is unset, the running app points at the upstream tag for the version it was built from. More in [CONTRIBUTING.md](CONTRIBUTING.md#source-offer-if-you-ship-a-modified-version).

</details>

---

<div align="center">

Built with love in Vancouver, British Columbia, by [Parallel79°](https://parallel79.com/).

[Contact](https://10xwiki.com/contact.html) · [hello@parallel79.com](mailto:hello@parallel79.com)

</div>
