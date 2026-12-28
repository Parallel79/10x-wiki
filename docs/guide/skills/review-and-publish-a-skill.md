# Review and publish a skill

**Who this is for:** admins of the skills bank, who decide what everyone's AI follows.
**Role needed:** Admin on the skills bank. Publishing is in the web app only: no AI can publish a skill.

## Steps
1. Select **Skills → Drafts**, then a draft.
2. Read it:
   - **Errors** must be fixed before it can be published. Send it back, or select **Edit** and fix it yourself.
   - **Warnings** don't stop it, such as fewer than two example requests, or overlap with another skill's "Use when". Read each one.
   - **Changes against the published version** (or **The whole skill**, for a new one): lines starting `+` are added, `-` removed. Added lines have a green background and removed ones red, and the Markdown and front matter are in colour (headings, keys, values, code, links), in light and dark mode.
   - **Preview:** the skill as people will read it.
3. Then either:
   - **Approve and publish.** If there are warnings, tick **I've read these warnings** first.
   - **Send back** with what should change. Its authors see your comment on the draft.

![A draft's review: its changes against the published version on the left, and Approve and publish and Send back on the right](../images/skill-review-desktop.png)

## What you should see
- After approving: the skill's page, "Every member's AI uses it from their next request.", and a new version in the **Versions** tab.
- After sending back: "Sent back. Its authors see your comment on the draft."

## Good to know
- Approve publishes exactly what you saw. If someone changed the draft after you opened it, approve is refused and you review again.
- You may approve a draft you helped write. Its versions then say "drafted and approved by the same person".
- Every publish is recorded in the skills bank's history and in the audit log.

## If it didn't work
- "The draft changed since you opened it. Review it again." Reload the draft, read the changes, approve again.
- "Fix the errors first: a draft with errors can't be published." Send it back or edit it.
- You don't see **Approve and publish**: you're a Contributor. Ask an admin of the skills bank.
