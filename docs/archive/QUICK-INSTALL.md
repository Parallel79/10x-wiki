> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. Current: `docs/SPEC.md` section 5, `docs/RELEASING.md`, and the guide's Install from GitHub page.

# Quick install from GitHub: plan

*10 December 2026. Q0 to Q4 are done (D114 to D118). 0.2.2-pilot is released, and `stable` is the default branch (D117). Left: manual checks 12.x, and Q5, the timed trial (manual checks section 13).*

## The goal
The obvious first move should just work: fork the repo, connect it to a new Worker in Cloudflare, keep every default, press Deploy. Then `/setup` makes sign-in, as for any other install. Updates come from GitHub's **Sync fork**.

What a person does:
1. On GitHub, **Fork** `Parallel79/10x-wiki`.
2. In Cloudflare: **Workers** → **Create** → **Import a repository** → choose the fork. Keep the name it suggests (`10x-wiki`) and every build setting. Press **Deploy**.
3. Open the new `workers.dev` address. It sends you to `/setup`: make a token, paste it, sign in. That's the existing Set up sign-in page.
4. Later, to update: on GitHub, **Sync fork**. Cloudflare redeploys by itself.

The installer (CLI) stays. This adds a second supported path; it doesn't replace it.

## What happened on 9 December
The user connected the repo to a new Worker on a test account. The build passed. The deploy failed: Cloudflare ran `npx wrangler deploy` at the repo root, and the config is in `apps/worker`.

## What stands in the way
| Problem | Why it matters | Step |
|---|---|---|
| The Wrangler config is in `apps/worker`, not at the root | Cloudflare's default deploy command fails, as it did on 9 December | Q1 |
| The storage namespace is fixed at `10x-wiki` | A Worker named anything else, in an account that has another install, shares that install's memory banks (review ST12, F22, D-I). A Git build can know the Worker's name; the old plan couldn't | Q2 |
| Sync fork follows the default branch, and ours is `main` | Every merge to `main` would reach every install, released or not | Q3 |
| The guide and README only know the installer | Nobody finds the quick path | Q4 |
| The repo is private | Nobody else can fork it | The user, after PR #7 |

## Steps

### Q0. Learn from the test account (the user, about 2 minutes)
On the test Worker from 9 December: **Settings** → **Build** → **Deploy command** = `npm run deploy -w @10x-wiki/worker`, then **Retry build**.

What it tells us, before any code changes:
- whether a Git build can deploy a Worker with an Artifacts binding (D83);
- that KV and Durable Objects are created by themselves;
- what Cloudflare does when the Worker's name isn't `10x-wiki`: fail, or override the name.

**Done when:** the result and the Worker's name are written down here.
- **Done (10 December), on `main` after Q1, Worker `10x-wiki` on the user's own account** (the live install had been deleted to free the name):
  - A Git build deploys the Artifacts binding: yes. It deployed with every build setting at Cloudflare's default.
  - KV is created by the first deploy. A KV store left by a deleted Worker of the same name blocks it ("a namespace with this account ID and title already exists"); deleting the old store fixed it.
  - The name: Workers Builds sets `WRANGLER_CI_OVERRIDE_NAME` to the connected Worker's name, and wrangler deploys under it whatever `wrangler.jsonc` says (wrangler 4.171.0 source). Not yet seen live with another name.

### Q1. The Wrangler config moves to the repo root
- `wrangler.jsonc` moves from `apps/worker` to the root. Its paths point into `apps/worker` (`main`, `assets.directory`).
- Its `build.command` runs the full preparation (build info, brand assets, scripts). Then plain `npx wrangler deploy` works on its own, with or without a build command.
- What follows the move:
  - the root `package.json` scripts;
  - `apps/worker` scripts and both vitest configs;
  - `wrangler.screens.jsonc` (it moves too);
  - `scripts/build-release.mjs`, which the installer uses to pack the Worker;
  - `scripts/test/dev-screens.test.ts`;
  - `docs/INSTALL-NOTES.md`.
- **Done when:**
  - from a fresh clone, `npm ci`, `npm run build` and `npx wrangler deploy --dry-run` work at the root;
  - the installer's release still packs the same Worker;
  - all tests, CI and the licensing checks pass.
- **Done (10 December, D114).** Evidence:
  - `npm run build` passes, and `npx wrangler deploy --dry-run` at the root runs the three preparation steps, then lists every binding (five Durable Objects, `OAUTH_KV`, Artifacts `10x-wiki`) and the 16 asset files.
  - From a fresh clone: `npm ci`, `npm run build`, and `npx wrangler deploy --dry-run` all pass. On a clean clone with no build step at all (only `npm ci`, as Cloudflare does by default), the dry run still runs all three preparation steps and uploads the same 2,231.57 KiB.
  - The installer's release packed before and after the move is the same Worker: same settings, same 12 assets byte for byte, same code apart from file-path comments and the source tree hash.
  - `npm test`: 54 files, 1153 passed, 26 skipped. A new test (`scripts/test/root-config.test.ts`) keeps the config at the root and its build command complete. `npm run check:licensing` passes.

### Q2. Each install's storage is its own
Two parts:
- **The namespace follows the Worker's name in a Git build.** Cloudflare's build passes the connected Worker's name (`WRANGLER_CI_OVERRIDE_NAME`, to be confirmed in Q0). The build step then sets the Artifacts namespace to that name, in the build's own copy of the config. The build info records both, and the Worker refuses to start if they differ.
- ~~**An install id in each bundle record (D-I).**~~ Dropped (D115).
- **Done when:**
  - a test build named `wiki-two` binds namespace `wiki-two`;
  - ~~a second install in the same namespace doesn't list, read or export the first one's memory banks~~ (a second install can't have the same namespace any more: D115);
  - existing installs keep every memory bank.
- **First part done (10 December, D115).** Built differently from the plan: the deploy stops, rather than the Worker refusing to start.
  - `npm run build`, Cloudflare's default build command for this repo, runs `scripts/worker-name.mjs follow` first. In a Git build whose Worker has another name, it writes that name into the build's copy of `wrangler.jsonc`, as both the Worker's name and the namespace.
  - Wrangler's own build command, inside `wrangler deploy`, runs `scripts/worker-name.mjs check` first. If the namespace isn't the name being deployed, the deploy stops and says how to fix it. This covers a cleared build command.
  - Evidence: a wrangler dry run as a Git build named `wiki-two` binds `ARTIFACTS (wiki-two)`. The same run with no build command stops with the fix. New tests in `scripts/test/worker-name.test.ts`. `npm test`: 55 files, 1161 passed, 26 skipped. Build and licensing checks pass.
  - Still to see live: a Worker with another name on the test account.
- **Second part (install id): dropped (D115).** Worker names are unique in an account and the namespace must equal the name, so two installs can't share storage. An id would only hide the memory banks from a Worker made again under the same name.
- **Still to do:** manual check 12.1 on the test account.

### Q3. Only released code reaches installs
- A `stable` branch becomes the repo's **default** branch, so forks and Sync fork follow it. Work and pull requests stay on `main`.
- Each release fast-forwards `stable` to the release's merge commit and pushes the tags. That goes into the release steps, with the plain `v<VERSION>` tag.
- **Git installs get the right update advice.** The build info records that Cloudflare built it (Workers Builds sets `WORKERS_CI`, to be confirmed). Admin → Health then says "Sync your fork on GitHub" instead of the token-based update.
- **Done when:**
  - a fork's Sync fork brings the latest release and nothing after it;
  - Health shows the Git advice on a Git install and the old advice on an installer install.
- **Code and steps done (10 December, D116).**
  - The build info records `BUILD_FROM_GIT` when `WORKERS_CI` is set. Health's Version check on such an install says: "Cloudflare builds it from your copy of the 10x Wiki repository on GitHub", with the fix "open your copy on GitHub and press Sync fork". Tested in `apps/worker/src/health.test.ts`, in core and through the Health page. An installer install keeps its update link.
  - `docs/RELEASING.md` has the release steps. They move `stable` forward with a plain push (never a force push) and push both tags.
- **Still to do, with the owner's yes:**
  1. **Release 0.2.2 first.** `stable` can't start at `v0.2.1`, because that version still has its Wrangler config in `apps/worker`, so a fork of it fails to deploy. 0.2.2 carries Q1 to Q3.
  2. **Create `stable`** at 0.2.2's merge commit, and make it the default branch (`docs/RELEASING.md`, "Setting up stable").
  3. **Switch the live `10x-wiki` Worker's branch** from `main` to `stable`, so merges stop deploying to it.
  4. Manual checks 12.4 and 12.5.

### Q4. Docs
- A README section, **Install**, with the four steps.
- A guide page, `install/install-from-github.md`, with what to keep at default, the name rule, and what to do when the build fails.
- `install/install-10x-wiki.md` and `install/update-10x-wiki.md` offer both paths.
- A decision: Git install is supported. It partly replaces D62 and D77, and records Q2's rule.
- Manual checks for Q5.
- **Done (10 December, D118).**
  - README: an **Install** section with the four steps.
  - New guide page `install/install-from-github.md`. It covers:
    - what to keep at its default, and what to turn off (Preview builds, Protect with Cloudflare Access);
    - the name rule;
    - never deleting a live Worker;
    - each build failure seen so far.
  - `install-10x-wiki.md` leads with install from GitHub. `update-10x-wiki.md` has a Sync fork section.
  - Also updated: `set-up-sign-in.md`, Check health, the troubleshooting table, the guide index and `llms.txt`.
  - Manual checks section 13 (Q5).

### Q5. Live trial on the test account
- A fresh fork. Import it with every default. `/setup`, sign in, connect Claude, save a page.
- Then a second install in the same account under another name. It sees none of the first one's memory banks.
- Then a release on `stable`, Sync fork, and the redeploy.
- Time it: the install goal is under 20 minutes (A6).

## Not chosen
- **The "Deploy to Cloudflare" button.** It needs a public repo, which is fine now. But it *clones* the repo rather than forking it, so there is no Sync fork for updates. Its docs still don't list Artifacts among the resources it creates. It also needs the app to be self-contained in one folder. Checked against Cloudflare's docs on 9 December 2026. Revisit if Cloudflare adds forks or Artifacts.
- **Connecting our repo directly, without a fork.** Every push to it would deploy to that install, and Cloudflare only lists repos the person's GitHub account can install its app on.

## Answers (10 December)
1. **D-I:** yes, the recommended rule. *Reversed the same day (D115): dropped.* The first time an install lists its memory banks after the update, it claims those with no install id, with an audit entry for each.
2. **`stable` is the default branch.** Work and pull requests stay on `main`.
3. **Several installs in one Cloudflare account are supported.** Storage follows the Worker's name (Q2).

Next: the user tries the test Worker again with every build setting at its default (Q0, now on top of Q1). Then Q2.
