# Intent: Bring back a retired skill ([PAR-106](https://linear.app/parallel79/issue/PAR-106/a-retired-skill-cant-be-brought-back-in-the-web-app-though-retire-says))

Author: PM with Shahed | Status: draft | Size: normal | Risk: low (one small core change, see Constraints)

## Problem

An admin who retires a skill or agent can't bring it back in the web app, although the app says they can. The confirm step and the message afterwards both say "Its history keeps it, and Roll back brings it back." But the skill leaves the library and its page answers "Not found", so there is no Roll back button.

The same happens after rolling back a skill's only version: nothing is published, and there is nowhere to undo it.

Today's way round is to write the skill again under the same name and publish it. The old text can't be read in the web app, so the admin needs their own copy.

**Evidence:** found while building [PAR-102](https://linear.app/parallel79/issue/PAR-102/skills-library-redesign-agents-their-skills-then-files) on 2026-12-28, and reproduced that day in a local copy of the current version. No user or pilot has reported it, and how often skills are retired by mistake is unknown.

**Also found:** Roll back undoes whatever happened last. In the same test, sending it twice for a retired skill brought the skill back, then took it away again. A button built directly on it would do that on a double press.

## Proposed outcome

"I retired the wrong skill. I opened Activity, pressed Bring back, and everyone's AI had it again."

* **Activity** has a new section for admins, **Out of use**, between Needs attention and History. It lists every skill and agent that was published once and isn't now, newest first: name, skill or agent, what happened, who and when, and "Draft open" if there is one. With nothing to list, the section isn't shown.
* **Bring back** opens a confirm step that says which version's content will be published and its new number. Confirming publishes it and opens the skill's page, with a message saying it's back.
* **The messages tell the truth.** Retire's confirm step, the message after it, and both messages for rolling back an only version say it can be brought back from Activity. The messages afterwards link there.

**Mocks** (attached): 1, Activity at 1280 px. 2, the phone view, the confirm step and the message after Retire. They show layout and wording; spacing follows the app's own styles.

## Affected users and systems

* Admins of the skills bank. Everyone's AI gets the skill again from its next request.
* The web app's Activity tab, and the Retire and Roll back messages.
* The guide page "Roll back or retire a skill", which today explains the gap, and any other page this makes untrue.

## Constraints

* **Admins only, web only,** as Roll back is today. Contributors and viewers don't see the section and are refused if they try.
* **A retired skill's own address doesn't change.** It answers as it does today, so nobody learns from it that a name or a draft exists.
* **Bring back only ever brings back.** If the skill is already published again, because of a double press, an old page or another admin, nothing changes and the page says so.
* **The list is complete.** It doesn't stop at the 100 changes History shows.
* An open draft under the same name is left as it is.
* **Core change, accepted with this intent:** core may gain a way to list what is out of use, and a check that Bring back acts only on something out of use. Who may do what, the stored format, the version numbering and the AI tools don't change. Anything more: stop and ask.
* Works without JavaScript and at 390 px, with 44 px targets.

## Out of scope

* Reading or comparing old versions' text.
* Choosing an older version. Bring back publishes what the skill last had.
* Bringing back through an AI app.
* Erasing a retired skill for good.
* The same double-press risk in the existing Roll back button on a published skill. If the engineer finds it real, open a separate ticket.

## Acceptance checks

* An admin retires a skill, then brings it back using only the web app. Its earlier files are published as a new version, and an AI gets it again.
* The same works for an agent, and after rolling back a skill's only version.
* Confirming twice, or from an old page after someone has published that name again, leaves the published skill as it is and says so.
* A skill retired more than 100 changes ago is still listed.
* A skill with an open draft can be brought back, and the draft is unchanged.
* Contributors and viewers see no section and are refused. For them, a retired skill's address answers as it does today.
* The Retire and Roll back messages match what the app can do.
* Works with JavaScript off, and at 390 px.
* The guide says how to bring a skill back, and no longer says there is no page for it.

## Success signal

Two weeks after release, an admin has retired and brought back a test skill on a live install without help or the guide. Real use will be rare, so silence proves little.

## Open questions

None that block design. Moving this to Ready for Build accepts two choices made here: a list in Activity (not a separate page for each retired skill), and the label "Bring back" (not "Roll back").
