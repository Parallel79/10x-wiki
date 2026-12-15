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
