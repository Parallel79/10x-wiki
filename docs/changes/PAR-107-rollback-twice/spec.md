# Spec: Roll back acts only on what the admin saw (PAR-107)

From [intent.md](intent.md). "Skill" means a skill or an agent. "Admin" is an admin of the skills bank.

## Reproduced

On `main` at `032f046`, with a temporary test through the web pages (in-memory storage):

| What was sent | Published afterwards |
|---|---|
| v3 is good, v4 is bad; Roll back once | v5, the good content |
| The same form again | **v6, the bad content**, and the page says "Rolled back" |
| The form twice at once | Two new versions, and the content it started with |
| Roll back a skill's only version, then the same form again | Nothing, then **published again** |
| Retire, from a page opened before someone else published v9 | Nothing: v9 is retired, though the admin never saw it |

## Requirements

- **R1.** Roll back acts only if the skill's latest publish, roll back or retire is still the one the admin saw on the confirm step. Otherwise nothing changes: no new version, no change to any file, no audit entry.
- **R2.** So a double press, the Back button and an old page undo one change at most. Two admins confirming at once give one new version.
- **R3.** When it's refused and the skill is still published, its page shows with: "*name* changed since you opened this page, and is now v5. Nothing was rolled back. Look again before you roll it back."
- **R4.** When it's refused and nothing is published any more, Activity shows with: "*name* isn't published any more. Nothing was changed." The skill is listed there under **Out of use**.
- **R5.** Rolling back twice on purpose still works. From a fresh page, a second roll back undoes the first, as SKT13 checks.
- **R6.** The confirm step describes the same change that its form carries, even if someone publishes while the page is being read.
- **R7.** A form without the id is refused in the same way. This covers a page left open while the new version is deployed.
- **R8.** Editing or saving a draft doesn't count as a change: Roll back still goes through.
- **R9.** Unchanged: who may roll back, the words they're refused with, the web-only rule, version numbers, stored files, audit entries, AI tools and Bring back.
- **R10.** *Only if the owner says yes to the question below.* Retire follows R1 to R4 and R6 to R8, with "Nothing was retired. Look again before you retire it."

## Design

**Core** (`skills-publish.ts`): `rollbackSkill` takes `{ name, change }` instead of `{ name }`. Under the bank's lock, it compares `change` with the skill's latest change and refuses as `stale` if they differ. The permission check stays first, so nobody else learns anything from the new refusal.

`change` is required, not optional: a caller that forgot it would bring the bug back unnoticed. The web app is the only caller. About a dozen calls in existing tests need the new input; what they expect doesn't change.

**Web** (`skills.ts`, `skills-page.ts`): the confirm step's form gains a hidden `change`, as Bring back's has. The page already reads the version list, so there is no extra read. The confirm step takes its words from the same list entry as the id (R6).

After a refusal, the skill's page is read again. If the skill is gone, Activity is shown instead of "There's no published skill by that name", which wouldn't explain what happened.

**No layout changes,** so there are no mocks. The new messages use the existing banner.

## Acceptance checks

| Check | Shows |
|---|---|
| A1. The same roll back form twice: one new version, the good content stays, R3's message | R1, R2, R3 |
| A2. The form sent twice at once: one new version | R2 |
| A3. A skill's only version, rolled back twice: still nothing published, R4's message, and it's under Out of use | R1, R4 |
| A4. An old page after someone else published: their version stays | R1, R3 |
| A5. Two roll backs, each from a fresh page: the second undoes the first | R5 |
| A6. A form with no id, and one with a made-up id: refused, nothing changed | R7 |
| A7. A draft saved between opening and confirming: the roll back goes through | R8 |
| A8. Refused presses add nothing to the history or the audit log | R1 |
| A9. Contributors and viewers get the same refusal as before, with a right or a wrong id | R9 |
| A10. The existing roll back and bring back tests pass with their expectations unedited | R9 |
| A11. A real double press in the browser, with JavaScript on and off | R2 |
| A12. If R10 is approved: A1 to A4 and A6 to A9 for Retire | R10 |

A1 to A9 run on both in-memory and Cloudflare storage. The failing tests are committed before the fix.

## Concerns

- **Core interface:** one function's input changes. This is why the spec needs approval on its own.
- **Permissions, sign-in, stored formats, licence, dependencies:** no change.
- **Compatibility:** nothing stored changes, so reverting the merge is safe.
- **Speed:** no new reads when a roll back succeeds.
- **Docs:** the guide page `skills/roll-back-or-retire-a-skill.md`, `docs/SKILLS-BANK.md` 6.4 and its test table, `docs/UI-SPEC.md` if it describes the confirm step, the manual checks, and a new decision (D189 if it's still free).

## Question for the owner

**Should Retire get the same check (R10)?** Recommended: yes. The last row of the table shows it taking down a version the admin never saw. It uses the same form and the same comparison, so it adds little. Without it, Retire stays as it is today, and Bring back can undo the mistake.
