# Review and publish a skill

**Who this is for:** admins of the skills bank, who decide what everyone's AI follows.
**Role needed:** Admin on the skills bank. Publishing is in the web app only: no AI can publish a skill.

## Steps
1. Select **Skills → Review**. It lists every open draft, in the order to approve them. Start at the top and select **Review** beside a draft.
2. Read it:
   - **Errors** must be fixed before it can be published. Send it back, or select **Edit** and fix it yourself.
   - **Warnings** don't stop it, such as fewer than two example requests, or overlap with another skill's "Use when". Read each one.
   - **Changes against the published version** (or **The whole skill**, for a new one): lines starting `+` are added, `-` removed. Added lines have a green background and removed ones red, and the Markdown and front matter are in colour (headings, keys, values, code, links), in light and dark mode.
   - **Preview:** the skill as people will read it.
3. Then either:
   - **Approve and publish.** If there are warnings, tick **I've read these warnings** first.
   - **Send back** with what should change. Its authors see your comment on the draft.

![A draft's review: its changes against the published version on the left, and Approve and publish and Send back on the right](../images/skill-review-desktop.png)

## The order
![The Review tab: drafts grouped by agent and numbered, with a skill's checks beside it and an agent that waits for its skills](../images/skills-review-desktop.png)

- Drafts are grouped by agent: first the agents that have a draft themselves, then published agents that use a drafted skill, then the skills **On their own**.
- In a group, the skills come first and the agent's own draft last. So if you approve from the top, no agent is published before a skill it needs.
- A skill that several agents use is listed once, in the first of their groups.
- **Waits for** names the skills an agent's draft needs that are still drafts. **Needs** names the ones that aren't published and have no draft: ask for them, or take them out of the agent.
- The order is advice. You can review any draft at any time.

## What you should see
- After approving: the skill's page, "Every member's AI uses it from their next request.", and a new version in the **Versions** tab.
- After sending back: "Sent back. Its authors see your comment on the draft."

## Good to know
- Approve publishes exactly what you saw. If someone changed the draft after you opened it, approve is refused and you review again.
- You may approve a draft you helped write. The audit log then says "drafted and approved by the same person".
- Every publish is recorded in the skills bank's history and in the audit log.

## If it didn't work
- "The draft changed since you opened it. Review it again." Reload the draft, read the changes, approve again.
- "Fix the errors first: a draft with errors can't be published." Send it back or edit it.
- "The skills of *an agent* couldn't be read": the order may be wrong for that agent. Reload the page. If it stays, open the agent and read which skills it names.
- "*N* drafts are listed without their checks." With more than 50 drafts, only the first 50 show them. Open a draft to see its checks.
- You don't see **Approve and publish**: you're a Contributor. Ask an admin of the skills bank.
