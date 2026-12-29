# Plan: Roll back and Retire act only on what the admin saw (PAR-107)

Builds [spec.md](spec.md). On 2026-12-29 the owner approved the spec, included Retire (R10), and asked for the plan to be written and carried out without a second stop.

## Files that change

| File | Change |
|---|---|
| `packages/core/src/skills-publish.ts` | `rollback` and `retire` take the change the admin saw, and refuse as `stale` under the lock |
| `packages/core/src/index.ts` | The two inputs on `Core` |
| `packages/surfaces/web/src/skills.ts` | Passes the id on; shows Activity when the refused skill is no longer published |
| `packages/surfaces/web/src/skills-page.ts` | The confirm step's hidden id; no form if the page shows another version than the latest (found in review) |
| `apps/worker/src/skills.test.ts`, `web-skills.test.ts` | New tests, on both adapter sets. Existing calls send the id; what they expect stays |
| `docs/guide/skills/roll-back-or-retire-a-skill.md`, `llms-full.txt` | The two new messages |
| `docs/SKILLS-BANK.md`, `docs/UI-SPEC.md`, `docs/DECISIONS.md` (D190), `docs/testing/manual-checks.md` (section 30) | As built |

Nothing in interfaces, adapters or MCP.

## Order of work

1. **Tests first.** SKT34 (roll back), SKT35 (retire) and a web test. **Done when:** the new ones fail because of the bug, the existing ones still pass, and they are committed.
2. **Core, then web.** **Done when:** both test files and the type check pass, without editing the tests from step 1.
3. **Browser.** A real double press on Roll back and on Retire, with JavaScript on and off. **Done when:** each makes one change, and the message reads well at 1280 and 390 px.
4. **Docs.** **Done when:** `check-spec` and `check-docs` pass.
5. **Review and proof.** A fresh reviewer, then CI. **Done when:** Important findings are fixed, each acceptance check has its evidence, and the pull request is ready.

## Risks and how to roll back

| Risk | What stops it |
|---|---|
| A roll back that should go through is refused | SKT13 and SKT14 keep their expectations; A5 and A7 |
| Retire gets slower: it now reads the history, as Roll back does | One read, made together with the one it has |
| A page open during the deploy | Refused with the reason; opening it again works (A6) |

**Rolling back:** revert the merge through a pull request. Nothing stored changes.

## Proof

The five checks in `docs/SDLC.md` section 7, with their real output in the pull request, and pictures of the two messages.
