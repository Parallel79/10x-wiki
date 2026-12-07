# Licence

The public build, 10x Wiki Community Edition, is open source (AGPLv3). It is licensed under [AGPL-3.0-only](https://github.com/Parallel79/10x-wiki/blob/main/LICENSE). Anyone may use that build, companies included, at no charge, on the AGPL's terms.

A one-time [commercial licence](https://github.com/Parallel79/10x-wiki/blob/main/COMMERCIAL-LICENSE.md) is available for anyone who cannot meet the AGPL's terms, or who wants the commercial build. The commercial build is not open source. There is no subscription.

Contributions are under the [Contributor Licence Agreement](https://github.com/Parallel79/10x-wiki/blob/main/CLA.md), described in [CONTRIBUTING.md](https://github.com/Parallel79/10x-wiki/blob/main/CONTRIBUTING.md). The name and logo are not part of the AGPL. See [TRADEMARKS.md](https://github.com/Parallel79/10x-wiki/blob/main/TRADEMARKS.md).

Third-party notices for the packages and fonts shipped with the app are in [NOTICE](https://github.com/Parallel79/10x-wiki/blob/main/NOTICE).

## Source offer

If you modify this software and run it so other people use it over a network, the AGPL requires you to offer them your source. Set the Worker variable `SOURCE_URL` to the URL of your source tree, the page where `LICENSE`, `NOTICE` and `COMMERCIAL-LICENSE.md` sit beside each other. When `SOURCE_URL` is unset, the app points at the upstream tag for the version it was built from, with the git tree hash of that build in the link.

The running app shows that link in the footer, in the MCP `initialize` result (`serverInfo.websiteUrl`, and again in `instructions`), at `/source` (a redirect), and as JSON at `/.well-known/10xwiki-source`.
