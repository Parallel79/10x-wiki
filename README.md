# 10x Wiki

A company brain the customer owns. Spec: `docs/SPEC.md`. Build plan: `docs/PLAN.md`. Decisions: `docs/DECISIONS.md`.

## Layout (spec 2.1)
```
packages/interfaces          storage, permissions, identity, search, coordination
packages/core                bundle rules; imports interfaces only
packages/brand               name, logo and licence strings; a fork replaces this folder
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

## License

10x Wiki Community Edition, the public build, is open source (AGPLv3). It is licensed under [AGPL-3.0-only](LICENSE). Anyone may use that build, companies included, at no charge, on the AGPL's terms.

A one-time [commercial licence](COMMERCIAL-LICENSE.md) is available for anyone who cannot meet the AGPL's terms, or who wants the commercial build. The commercial build is not open source. There is no subscription.

Contributions need the contributor licence agreement. See [CONTRIBUTING.md](CONTRIBUTING.md). The name and logo are not part of the AGPL grant. See [TRADEMARKS.md](TRADEMARKS.md).

Third-party notices are in [NOTICE](NOTICE). The same statement, for the docs, is in `docs/license.md`.

If you modify this software and let other people use it over a network, the AGPL requires you to offer them your source. Set the Worker variable `SOURCE_URL` to the URL of your source tree: the page where `LICENSE`, `NOTICE` and `COMMERCIAL-LICENSE.md` sit beside each other. When `SOURCE_URL` is unset, the running app points at the upstream tag for the version it was built from.
