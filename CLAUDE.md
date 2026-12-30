# 10x Wiki
Read docs/SPEC.md and docs/SDLC.md before any work. docs/README.md maps the folder.
- Do only the step you are given. Stop at its "Done when" and report evidence. An approved bug brief is one step: it runs through the merge and the live check (docs/SDLC.md, Bug fixes).
- Core never imports a vendor SDK.
- No secrets in the repo. It's public, so never name a customer in it, or in an issue or PR.
- If current vendor docs contradict the spec, stop and tell me.
- Record decisions in docs/DECISIONS.md.
- A new feature's spec and plan go only in docs/changes/PAR-nn-name/. Don't work from docs/archive/: it is history.
- Pictures of a change stay in its docs/changes folder until the ticket's last PR is merged, then they are deleted from main. Link them in the PR by commit, so the links keep working.
- Write PR and release text from the DECISIONS.md entries, not from memory. A bug fix without a decision uses its brief, made safe for a public repo.
- The user merges, or tells you to. The only exception is an approved bug fix and its revert (docs/SDLC.md, Bug fixes).
- Merge PRs with a merge commit and keep the branch.
- To type-check a single script outside the build: `npx tsc --ignoreConfig --strict --noEmit <file>`.
- Before taking a D-number, check origin/main's docs/DECISIONS.md. Branches clash, so renumber upward before opening the PR.
- Merging to main deploys the live 10x-wiki Worker. hannah, demo-brain and claudia deploy only from stable (a release); claudia is on another Cloudflare account, so check it with the user. Preview builds must be off on every Worker (Settings → Build), because 10x Wiki doesn't support them (D193). If a PR shows a red "Workers Builds" check that says it needs a `previews` block, they are on again; ask the user to turn them off. Any other red one is a failed deploy. A finished deploy can serve old files for up to a minute, so retry before calling it stale.
- Wrangler's sign-in gets 403 on the Workers Builds API. For build logs or settings, ask the user to open the dashboard.
- A new worktree needs its own `npm ci` first. Without it, scripts pick up the parent checkout's packages and fail in odd ways.
- The full suite takes about 10 minutes on one computer. CI runs it in four parts (D192). Run it in the background with `> file 2>&1`, not piped to `tail`, so the names of failing tests are kept.
- HT1 (health-check.test.ts) and the linear-time test (markdown.test.ts) can time out under full-suite load. Rerun the full suite; never loosen their limits. Don't run Cloudflare-storage tests beside `wrangler dev` or another suite: they time out.
- `console.log` in Worker tests doesn't show. To see a value, throw it in an error.
- CI needs an open pull request (a draft will do) with no conflict with main. Rerun only its newest run: rerunning an old one cancels the newest (D192).
- CI's parts are shared out by the times in `scripts/test-parts.mjs` (D194). Add a test file there when it takes more than about 10 seconds in CI, and move its entry when you rename or split it.
- A test file's tests run one after another, so split a file that grows past the others. The skills tests' shared set-up is in apps/worker/src/testing/. The local Artifacts simulator starts several git processes for each read, which is most of a storage test's time.
- PRs target main. The default branch is stable, which holds releases only, so always pass the base explicitly.
- Never tell a user to delete a live Worker or clear its Build command (it must stay `npm run build`). Deleting a Worker wipes its members, roles and audit log.
- Releases follow docs/RELEASING.md.
- Core text holds word marks such as `\u0001one\u0001`. Tests assert the mark, not the display word.
- The brief and the server instructions are full (D180). The brief's worst-case test is at exactly 2,000 bytes, and the instructions are at 1,498 of 1,500 characters at the 30-character word. Put a new rule for the AI in a tool's description, or take as many bytes out as you add.
- When an AI app reports something slow, time the tool itself first. The app's time is the whole turn: its other calls and its thinking.
- A change to the sign-in or consent pages can break `scripts/screens.mjs` and the test helpers that walk OAuth. Run `npm run screens` before the release, not at it.
- Never answer a form POST with a redirect to an app's address. CSP `form-action` also covers every redirect after the post, and the app's address may redirect again (www.cursor.com → cursor.com). Use `backToApp` in apps/worker/src/pages.ts (D179). Chrome's CSP error names the form's own URL, not the one it blocked.
- `escape` and the `html` tag (packages/surfaces/web/src/html.ts) write numeric entities: `>` becomes `&#62;`, not `&gt;`. Tests must expect those.
- To see a UI change locally: `npx wrangler dev -c wrangler.screens.jsonc --port 8799 --persist-to /tmp/<dir>`, seed with `/__dev/seed` (and `/__dev/skills`), sign in at `/sign-in/start` (sam is an admin, ana a contributor). Drive it with playwright-core, channel "chrome", from a script inside the repo so the package resolves.
- When renaming your D-number, change only your own files. Other files cite the real decision with that number.
- If a PR conflicts when you merge it, another PR has usually just added a decision. Merge origin/main, keep both decisions in number order, run the checks again and wait for CI before merging.

## Keep the spec current (D159)
docs/SPEC.md describes the design as built now; docs/DECISIONS.md says why it changed.
- A decision that changes the design ends its heading with the file it changes: "— spec 6 change", "— UI-SPEC change", "— HEALTH-CHECK.md change". Edit that file in the same pull request: change the sections it makes untrue, cite the decision, and keep section numbers (decisions cite them). Don't add history to the spec; that goes in the decision.
- Before opening a pull request, check that SPEC.md is still true for what you built, even if no decision says "spec change".
- Number a new decision with the next free number on `main` when you start. Other worktrees may take it first: if `check-spec` says the number is used, renumber yours, and its references, to the next free one.
- `node scripts/check-spec.mjs origin/main`, after `git fetch`, runs the same check CI runs. The local `main` is usually stale, and then every recent decision counts as new.
- check-spec and check-docs read committed changes only. To check before you commit, run them in a temporary worktree at a throwaway commit of your changes (`git write-tree`, `git commit-tree`), with node_modules linked in.

## Keep the guide current (D161)
docs/guide/ is the user guide: what people and their AIs see and do in this version. Every install serves it, so it must match the code.
- A pull request that changes what a person or an AI sees or does updates the guide pages it makes untrue, in the same pull request. New tools, screens, settings, refusals and limits count.
- If nothing in the guide becomes untrue, say why in the pull request's description or its decision: "Docs: none, because …". CI fails a change to the surfaces, core, the host Worker, the installer or the CLI that has neither.
- A new page goes in docs/guide/llms.txt. Then run `node scripts/build-guide-llms.mjs` and commit llms-full.txt.
- Every release decision has a "Docs:" line listing the guide pages changed since the last release, or "Docs: none, because …". `node scripts/check-docs.mjs --docs-line` prints it.
- `node scripts/check-docs.mjs origin/main`, after `git fetch`, runs the same check CI runs.
