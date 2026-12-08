# Contributing

Thank you for considering a contribution to 10x Wiki.

## Licence

The public build is open source (AGPLv3), licensed AGPL-3.0-only. See [LICENSE](LICENSE). A one-time commercial licence is also available. See [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md). The commercial build is not open source.

## Contributor Licence Agreement

Contributions require a Contributor Licence Agreement, not a Developer Certificate of Origin. A `Signed-off-by` line is not a substitute. A DCO does not give the project the right to offer a contribution under the commercial licence. The CLA does.

Read [CLA.md](CLA.md). It is Apache-style and covers both individuals and companies. It grants 1617289 B.C. Ltd. the right to sublicense and distribute contributions under proprietary terms, and the Holder promises that the AGPL core stays available under an OSI-approved licence.

CLA.md is a draft until a lawyer has reviewed it. The signing copy is that file. After review, the same text is published as a GitHub Gist, and the two are kept identical.

To sign, comment on your pull request with the statement in [CLA.md](CLA.md) section 7, including the full git commit of `CLA.md` you read. A company adds the company lines in that section.

## Agent provenance

When an agent wrote or edited part of a commit, add a trailer:

```
Assisted-By: <name of the agent>
```

The trailer records how the commit was produced. It is not a copyright assignment and it does not replace the CLA.

## Source offer, if you ship a modified version

If you modify this software and run it so other people use it over a network, the AGPL requires you to offer them the source of the version they are using. Set the `SOURCE_URL` variable on the Worker to the URL of your source tree: a URL where `LICENSE`, `NOTICE` and `COMMERCIAL-LICENSE.md` are reachable by appending those file names. When `SOURCE_URL` is unset, the running app points at the upstream tag for the version it was built from, with the git tree hash of that build.

## Trademark

The name and logo are not licensed under the AGPL. Forks and public hosting must rebrand. See [TRADEMARKS.md](TRADEMARKS.md). Rebranding means replacing `packages/brand`.

## Reports

Security reports go through the process in [SECURITY.md](SECURITY.md), not through a public issue.
