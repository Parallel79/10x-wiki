# 10x Wiki
Read docs/SPEC.md and docs/PLAN.md before any work.
- Do only the step you are given. Stop at its "Done when" and report evidence.
- Core never imports a vendor SDK.
- No secrets in the repo.
- If current vendor docs contradict the spec, stop and tell me.
- Record decisions in docs/DECISIONS.md.
- Write PR and release text from the DECISIONS.md entries, not from memory.
- Merge PRs with a merge commit and keep the branch.
- To type-check a single script outside the build: `npx tsc --ignoreConfig --strict --noEmit <file>`.
- Before taking a D-number, check origin/main's docs/DECISIONS.md. Branches clash, so renumber upward before opening the PR.
- Merging to main deploys the live 10x-wiki Worker. hannah, demo-brain and claudia deploy only from stable (a release); claudia is on another Cloudflare account, so check it with the user. Red "Workers Builds" checks on PRs are failing preview builds, not deploys.
- Wrangler's sign-in gets 403 on the Workers Builds API. For build logs or settings, ask the user to open the dashboard.
- A new worktree needs its own `npm ci` first. Without it, scripts pick up the parent checkout's packages and fail in odd ways.
- The full suite takes over 10 minutes. Run it in the background with `> file 2>&1`, not piped to `tail`, so the names of failing tests are kept.
- HT1 (health-check.test.ts) and the linear-time test (markdown.test.ts) can time out under full-suite load. Rerun the full suite; never loosen their limits.
- PRs target main. The default branch is stable, which holds releases only, so always pass the base explicitly.
- Never tell a user to delete a live Worker or clear its Build command (it must stay `npm run build`). Deleting a Worker wipes its members, roles and audit log.
- Releases follow docs/RELEASING.md.
- Core text holds word marks such as `\u0001one\u0001`. Tests assert the mark, not the display word.
- The brief and the server instructions are full (D180). The brief's worst-case test is at exactly 2,000 bytes, and the instructions are at 1,498 of 1,500 characters at the 30-character word. Put a new rule for the AI in a tool's description, or take as many bytes out as you add.
- When an AI app reports something slow, time the tool itself first. The app's time is the whole turn: its other calls and its thinking.
- A change to the sign-in or consent pages can break `scripts/screens.mjs` and the test helpers that walk OAuth. Run `npm run screens` before the release, not at it.

## Keep the spec current (D159)
docs/SPEC.md describes the design as built now; docs/DECISIONS.md says why it changed.
- A decision that changes the design ends its heading with the file it changes: "— spec 6 change", "— UI-SPEC change", "— HEALTH-CHECK.md change". Edit that file in the same pull request: change the sections it makes untrue, cite the decision, and keep section numbers (decisions cite them). Don't add history to the spec; that goes in the decision.
- Before opening a pull request, check that SPEC.md is still true for what you built, even if no decision says "spec change".
- Number a new decision with the next free number on `main` when you start. Other worktrees may take it first: if `check-spec` says the number is used, renumber yours, and its references, to the next free one.
- `node scripts/check-spec.mjs origin/main`, after `git fetch`, runs the same check CI runs. The local `main` is usually stale, and then every recent decision counts as new.

## Keep the guide current (D161)
docs/guide/ is the user guide: what people and their AIs see and do in this version. Every install serves it, so it must match the code.
- A pull request that changes what a person or an AI sees or does updates the guide pages it makes untrue, in the same pull request. New tools, screens, settings, refusals and limits count.
- If nothing in the guide becomes untrue, say why in the pull request's description or its decision: "Docs: none, because …". CI fails a change to the surfaces, core, the host Worker, the installer or the CLI that has neither.
- A new page goes in docs/guide/llms.txt. Then run `node scripts/build-guide-llms.mjs` and commit llms-full.txt.
- Every release decision has a "Docs:" line listing the guide pages changed since the last release, or "Docs: none, because …". `node scripts/check-docs.mjs --docs-line` prints it.
- `node scripts/check-docs.mjs origin/main`, after `git fetch`, runs the same check CI runs.
