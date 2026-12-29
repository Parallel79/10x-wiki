# Spec: Bring back a retired skill (PAR-106)

From [intent.md](intent.md) and its two mocks, which stay on the ticket. "Admin" and "contributor" are roles in the skills bank. "Viewer" is every other member. "Skill" means a skill or an agent unless it says otherwise.

## Requirements

### The list

- **R1.** For admins, `/skills/activity` has a section **Out of use** between Needs attention and History. It isn't there when nothing is out of use.
- **R2.** A skill is out of use when its latest publish, roll back or retire left nothing published under its name. A name that only ever had a draft is never listed.
- **R3.** The list is made from the whole history, not the 100 changes History shows. The latest to go out of use comes first.
- **R4.** Each row shows the name, Skill or Agent, "retired" or "rolled back", who and when, "Draft open" when there is a draft, and **Bring back**.

### Bringing one back

- **R5.** **Bring back** is a link to a confirm step on the same page. It says: "This publishes v1's content again, as v2. Every member's AI gets it from their next request." If there is an open draft, it adds: "Its open draft stays as it is."
- **R6.** Confirming publishes all the files the skill had before it went out of use, byte for byte, as its next version. It opens the skill's page with "Brought back. This is v2."
- **R7.** It acts only on the state the admin saw. If the skill has been published again, or anything else happened to it since, nothing changes. Activity shows again with the reason: "*name* is published already, as v2. Nothing was changed." or "*name* changed since you opened this page. Look again before you bring it back." An address for a name with nothing to bring back says "There's nothing to bring back under that name."
- **R8.** Two admins confirming at the same moment give one new version. The second gets R7's message.
- **R9.** An open draft is unchanged.
- **R10.** Admins only, in the web app only. Core refuses contributors, viewers, AI apps, devices, agents acting for someone, and every trigger except the web app. The refusal is the same whether or not the name exists.
- **R11.** The change is recorded as reinstating is today: kind `rollback`, "v2: reinstated with v1's content", and `skill_rolled_back` in the audit log, written first.

### Words

- **R12.** Retire's confirm step: "No AI gets it any more, and it leaves the library. Its history keeps it, and an admin can bring it back from Activity."
- **R13.** After Retire: "No AI gets it any more. Its history keeps it, and an admin can bring it back from Activity." After rolling back to nothing: the same line, under today's title. In both, "bring it back from Activity" links to the section.
- **R14.** The confirm step for a roll back that leaves nothing published also says an admin can bring it back from Activity.

### Unchanged

- **R15.** A retired skill's address, `/skills/s/<name>`, answers as today for everyone, admins included.
- **R16.** Contributors see Activity as today: History only. Viewers are refused.
- **R17.** The existing Roll back and Retire do what they do today. So do the AI tools, the stored files and the version numbers.
- **R18.** All of it works without JavaScript, at 390 px, in dark mode, with 44 px targets and nothing scrolling sideways.

## Design

**Core**, two additions in `skills-publish.ts`:

- `outOfUseSkills(principal)` reads the bank's history once and gives, for each skill out of use: name, kind, what happened, who, when, the id of that change, whose content comes back, and the next version number. It needs the `publishSkills` permission, as `skillUsage` does. The kind comes from the paths in the change that took it out of use (`SKILL.md` or `AGENT.md`), so no old file is read.
- `bringBackSkill(principal, { name, change }, acting)` takes the id the admin saw. Under the bank's lock it checks that this is still the skill's latest publish, roll back or retire, and that nothing is published. If not, it refuses as `stale`. Then it does what `rollback` does now; the two share that code.

Sending the change's id is the pattern approving a draft already uses: the admin acts on what they reviewed. A double press can't pass the check, because the first press adds a newer change.

**Web.** The confirm step is `/skills/activity?bringback=<name>`, and its form posts to `/skills/activity` with the session's token (D52). A name that isn't out of use shows Activity with R7's message and no form. Rows use the existing list style, with the button beside the text.

**Reading.** Activity gains one more read of the history, made together with the two it does today.

## Acceptance checks

| Check | Shows |
|---|---|
| A1. Retire, then bring back, with the web app alone: same bytes, next version, and `get_skill` serves it | R1, R5, R6, R11 |
| A2. The same for an agent, for a skill with reference files, and after rolling back an only version | R2, R4, R6 |
| A3. Confirm twice in a row; confirm two at once; confirm from an old page after the name was published again, and after it was brought back and retired again | R7, R8 |
| A4. A skill retired more than 100 changes ago is listed and can be brought back | R3 |
| A5. With an open draft: the draft's files and revision are the same afterwards. A name with only a draft isn't listed | R2, R9 |
| A6. Contributor, viewer, AI app, device, agent and other triggers are refused, with the same words for a real and an unknown name | R10, R16 |
| A7. A retired skill's address gives each role the same page as before this change | R15 |
| A8. The four messages, and where they link | R12, R13, R14 |
| A9. Pictures at 1280 and 390 px, with scripts off and in dark mode, compared with the mocks | R18 |
| A10. The guide's steps, followed in the running app | Guide |

## Concerns

- **Permissions:** none change. The new function has the same gate as Roll back and Retire.
- **Privacy:** only admins see the list. They can already read all of it in History.
- **Content:** an old version comes back without a new review, as Roll back does today. It may name a memory bank or an owner that has gone since. Needs attention lists that afterwards, as it does for any published skill.
- **Compatibility:** nothing stored changes. An older version reads what this one writes, so rolling the app back is safe.
- **Speed:** one more read of the history on Activity, for admins. I'll time it before and after on the sample bank.
- **Licence, dependencies:** none.
- **Docs:** the guide page, `docs/SKILLS-BANK.md` and `docs/UI-SPEC.md` change. A new decision, D187 if it's still free.

## Differences from the mock

- The mock says "its only version was rolled back". That isn't always true: a skill can have had several versions, been retired, published again and rolled back. The row says "rolled back".
- The confirm step adds the line about an open draft.

## Questions for Shahed

None.
