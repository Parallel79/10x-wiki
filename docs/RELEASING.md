# Releasing

How a version of 10x Wiki is released. Each step that reaches outside the repo (a push, a tag, a release, a deploy) needs the owner's yes first.

## Branches
- **`main`** is where work lands. Every pull request goes into `main`.
- **`stable`** is the repo's **default branch**. It only ever holds released code (D116).
  - Forks follow it. Sync fork on GitHub brings the newest release and nothing after it.
  - Cloudflare builds of a fork take it as their production branch, because it is the default.
  - It only moves forward to a release's merge commit on `main`. Nothing is committed to it directly.

## Steps
0. **Guide.** Every install serves `docs/guide` for its own version, so it must be true on the day of the release (D161).
   - Read the decisions since the last release's tag against the guide. Fix every page they make untrue, in a pull request into `main` or in the release's own.
   - `node scripts/check-docs.mjs --docs-line` lists the guide pages changed since the last release, as the line the release decision needs.
   - **Write the release notes** in `docs/guide/whats-new.md`, the guide's **Release notes** page (D195). They are the only place a release's notes are written. The EM writes them, from the decisions.
     - Add `## <version> (<day month year>)`, and move what's under "Next release" there.
     - Four parts, in this order, each a `###` heading: **What's new**, **After you update** (what changes for people without them doing anything, and what they must do), **Known gaps** (what isn't finished, and what no one has tried by hand), and **How to update**.
     - Write for the people who use 10x Wiki: no D-numbers, ticket numbers or test names. The page is public, so no customer names.
     - `node scripts/check-docs.mjs` fails when the version has no entry, a part is missing or empty, or "Next release" is left.
     - The owner approves the wording with the release's pull request.
   - Run `npm run screens` (it needs Chrome on your computer) and look at the changed images in `docs/guide/images/`. Commit them in the same pull request. CI doesn't take screenshots, but `check-docs` fails on an image that no page shows or that `screens.json` doesn't make (D167).
1. **Version.** In one pull request into `main`:
   - `apps/worker/src/version.ts`: `VERSION`, plain digits (`0.2.2`). The label, such as `-pilot`, is only in the tag (D108).
   - `apps/cli/package.json` and its entry in `package-lock.json`: the same version.
   - A decision in `docs/DECISIONS.md`: what ships and what changes for installs, with a **Docs:** line listing the guide pages changed since the last release, or "Docs: none, because …". CI fails the pull request without it, or when the list is wrong (`scripts/check-docs.mjs`).
2. **Merge it** when CI passes. Call the merge commit `M`. **Wait for `M`'s own CI and Docs runs on `main` to pass** before going on: the tags and `stable` don't start any (D192, D193).
3. **Check the source link.** Deploy `M` to the live install. Then check that `/.well-known/10xwiki-source` names the tree `git rev-parse M^{tree}`. Do manual check 27.1 there too: Sign out relies on something Cloudflare doesn't document (D185).
4. **Tags on `M`, both annotated:**
   - the labelled tag, such as `v0.2.2-pilot`;
   - the plain tag `v0.2.2`. The footer's Source link and the MCP instructions name `…/tree/v<VERSION>`, so AGPL §13 needs it.
5. **GitHub release** on the labelled tag, a pre-release while it is a pilot:
   - its text: the pilot warning and the commit it's built from; then what `node scripts/check-docs.mjs --release-notes` prints at `M`, unchanged; then the installer's steps. To change the notes, change the guide page (D195);
   - the CLI installer, built with `npm run build -w 10x-wiki` at `M`, attached as `10x-wiki-<version>-pilot.mjs` (no `v`, as since 0.1.0);
   - the user guide for the site, built at `M` with `npm run build:assets && node scripts/build-docs-zip.mjs`, attached as `10x-wiki-docs-<version>.zip` (D168);
   - `SHA256SUMS` for both.
6. **Move `stable` to `M`:**

   ```
   git fetch origin
   git push origin M:refs/heads/stable
   ```

   A plain push, never `--force`. GitHub refuses it unless `stable` is behind `M`, so `stable` can only ever move forward.
7. **Check.**
   - A fork's GitHub page offers **Sync fork**, and syncing it brings `M`.
   - Each Cloudflare Worker built from Git that follows `stable` redeploys by itself.
8. **The guide on 10xwiki.com** (D168). In `Parallel79/10x-wiki-website`, in a pull request into its `main`: delete `docs/`, unzip `10x-wiki-docs-<version>.zip` at the repository's root, and update `docs/`'s `lastmod` in `sitemap.xml`. Hostinger deploys the site's `main`. Then check that `https://10xwiki.com/docs/` says the new version at the bottom of the page.
9. **Hand off to the launch PM** (D195). The EM does this last, and only when all of these are true:
   - `https://10xwiki.com/docs/whats-new` shows this version's notes;
   - the GitHub release has the same notes;
   - every install we can check reports the new version, and the ones we can't are named;
   - the brief is on the private release ticket: what shipped, what people will notice, known gaps, what not to claim, which installs are on it, and links to the notes.

   Announcing starts from the published notes. If something in them is wrong, the EM fixes the page first.

## Setting up `stable` (once)
1. `git push origin <latest release's merge commit>:refs/heads/stable`.
2. GitHub → **Settings** → **General** → **Default branch**: `stable`.
3. Pull requests still target `main`. Choose it as the base when GitHub suggests `stable`.
