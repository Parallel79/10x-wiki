# Security

## Reporting a vulnerability

Report a vulnerability through GitHub private vulnerability reporting on this repository (Security, then Report a vulnerability).

Do not open a public issue for a vulnerability, and do not describe it in a public pull request. A public report can put pilot installs at risk before they have a fix.

We will acknowledge a report within 7 days.

## Supported versions

Only the newest release is supported. Releases are pilot pre-releases, listed on the [releases page](https://github.com/Parallel79/10x-wiki/releases). The `stable` branch always holds the newest one.

A fix lands on `main` and ships in the next release. Older releases get no separate fix. To get a fix, update your install: see [Update 10x Wiki](docs/guide/install/update-10x-wiki.md). For an install built from GitHub, that means pressing **Sync fork**.

How a release reaches `stable`: [docs/RELEASING.md](docs/RELEASING.md).

## What this covers

This policy covers the 10x Wiki software in this repository. It does not cover a customer's Cloudflare account, their identity provider, or a third-party AI client.
