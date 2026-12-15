# 10x Wiki
Read docs/SPEC.md and docs/PLAN.md before any work.
- Do only the step you are given. Stop at its "Done when" and report evidence.
- Core never imports a vendor SDK.
- No secrets in the repo.
- If current vendor docs contradict the spec, stop and tell me.
- Record decisions in docs/DECISIONS.md.
- Local UI: in apps/worker run `npx wrangler dev -c wrangler.screens.jsonc --persist-to <dir>`, then `POST /__dev/seed` for test people and memory banks.
- Restart `wrangler dev` after changing browser JS, CSS or Worker code outside its watched folder; otherwise it serves the old version.
- Never write "bundle" in text people see; use the `W.*` markers from packages/core/src/marks.ts. "Bundle" stays only in code, tool names and the OKF spec.
