# Plan: Bring back a retired skill (PAR-106)

Builds [spec.md](spec.md), in one pull request: this draft one, once you approve it.

## Files that change

| File | Change |
|---|---|
| `packages/core/src/skills-publish.ts` | `outOfUseSkills` and `bringBackSkill`; the body `rollback` shares with it moves into one function |
| `packages/core/src/index.ts` | The two on `Core`, and their types |
| `packages/surfaces/web/src/skills.ts` | The section, the confirm step, the form, the messages |
| `packages/surfaces/web/src/skills-page.ts` | The words in the two confirm steps |
| `apps/worker/public/assets/app.css` | The row with its button |
| `apps/worker/src/skills.test.ts`, `web-skills.test.ts` | The tests below, on both adapter sets |
| `docs/guide/skills/roll-back-or-retire-a-skill.md`, other guide pages this makes untrue, `llms-full.txt` | How to bring one back; the note about the gap goes |
| `docs/SKILLS-BANK.md` 6.3, 6.4, 6.9; `docs/UI-SPEC.md` 2.11; `docs/SPEC.md` if it becomes untrue | As built |
| `docs/DECISIONS.md` | One decision, D187 if still free on `main` that day |
| `docs/testing/manual-checks.md` | A new section 29 |
| `docs/changes/PAR-106-bring-back-a-retired-skill/` | These files, the pictures and their list |

Nothing in interfaces, adapters or MCP.

## Order of work

1. **Core tests, failing first.** A1 to A6 at core level. **Done when:** they fail because the functions don't exist, and are committed.
2. **Core.** **Done when:** those tests pass, and the existing skills tests pass unedited, including SKT10, SKT13 and SKT14.
3. **Web tests, failing first, then the web change.** A1 to A8. Existing tests change only where they quote a message this changes. **Done when:** all of `web-skills.test.ts` passes.
4. **Pictures and timing.** Retire samples in a local copy, then take Activity, the confirm step and the message after Retire: 1280 and 390 px, one set with scripts off and dark. Time Activity with and without the new read. **Done when:** the pictures match the mocks apart from the differences in the spec, and the times are in the pull request.
5. **Docs.** Guide, spec, decision, manual checks. Follow the guide page in the running app. **Done when:** `check-spec` and `check-docs` pass and every step on the page works as written.
6. **Review and proof.** A fresh reviewer that didn't write the code checks the diff against the spec and plan. **Done when:** Important findings are fixed, each acceptance check is matched to its evidence, CI passes, and the pull request is ready for you.

## Risks and how to roll back

| Risk | What stops it |
|---|---|
| Moving `rollback`'s code changes what Roll back does | The existing tests stay as they are and must pass |
| A double press, or two admins, take the skill away again | The check is under the bank's lock, and A3 tests it, two at once included |
| Contributors learn something new | A6 and A7 compare pages and refusals for each role |
| Activity gets slower | Timed in step 4. If it adds more than half a second on the sample bank, one history read is shared instead |

**Rolling back:** revert the merge through a pull request. Nothing stored changes, and a skill already brought back stays published.

## Proof

`npm run build`, `npm test`, `npm run check:licensing`, `check-spec` and `check-docs`, with their real output in the pull request, plus the pictures.

After the merge you check section 29 on 10x-wiki. hannah, demo-brain and claudia get it with the next release.

## Separate ticket

Pressing **Roll back** twice on a published skill also undoes itself: the second press puts back what the first removed. The intent leaves that out, so it has its own ticket, PAR-107.
