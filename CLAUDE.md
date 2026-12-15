# 10x Wiki
Read docs/SPEC.md and docs/PLAN.md before any work.
- Do only the step you are given. Stop at its "Done when" and report evidence.
- Core never imports a vendor SDK.
- No secrets in the repo.
- If current vendor docs contradict the spec, stop and tell me.
- Record decisions in docs/DECISIONS.md.

## Keep the spec current (D133)
docs/SPEC.md describes the design as built now; docs/DECISIONS.md says why it changed.
- A decision that changes the design ends its heading with the file it changes: "— spec 6 change", "— UI-SPEC change", "— HEALTH-CHECK.md change". Edit that file in the same pull request: change the sections it makes untrue, cite the decision, and keep section numbers (decisions cite them). Don't add history to the spec; that goes in the decision.
- Before opening a pull request, check that SPEC.md is still true for what you built, even if no decision says "spec change".
- Number a new decision with the next free number on `main` when you start. Other worktrees may take it first: if `check-spec` says the number is used, renumber yours, and its references, to the next free one.
- `node scripts/check-spec.mjs main` runs the same check CI runs.
