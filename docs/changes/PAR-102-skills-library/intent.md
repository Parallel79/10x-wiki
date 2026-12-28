# Intent: Skills library redesign ([PAR-102](https://linear.app/parallel79/issue/PAR-102/skills-library-redesign-agents-their-skills-then-files))

Author: PM with Shahed | Status: accepted | Size: normal | Risk: low (web only)

## Problem

People who manage a company's skills see one flat table at `/skills`. Agents and skills are mixed, long descriptions make tall rows, nothing shows which skills belong to which agent, and publishing related drafts means working out the order yourself. Evidence: the owner's own use.

## Proposed outcome

"I can see each agent and its skills, open any skill's files, and know what to approve first."

* **Library:** search and filters; one open card per agent with its skills; other skills under "On their own"; shared skills under each agent that uses them; a New menu (skill, agent, import).
* **Skill or agent page:** breadcrumbs, Instructions and Versions tabs, published files, facts, Edit, and a menu with Roll back and Retire.
* **Review:** drafts grouped by agent, skills before the agent, "Waits for <name>". This is guidance and blocks nothing.
* **Activity:** Needs attention (admins), then History.

## Affected users and systems

Everyone who opens Skills in the web app.

## Constraints

* Web only: no change to skill format, CATALOG.md, MCP, brief, permissions, approval rules, core or interfaces. If a step needs one, stop and ask.
* Who sees what stays as today: viewers see no drafts, and usage counts are for admins only.
* Works without JavaScript, strict CSP, container queries, 390px, 44px targets. Web reads don't count as skill use.
* Merging to `main` deploys the live Worker, so each pull request must work on its own.

## Out of scope

Changing the editor or the diff review screen, new health checks, and anything under Constraints.

## Acceptance checks

* Every published agent and standalone skill shows correctly (today: 4 agents and 1 standalone skill).
* Every skill in an agent links to it. Every file is reachable from its skill, and none is listed in the library.
* Five related test drafts appear in approval order.
* Works with JavaScript off, and at 390px.

## Success signal

Two weeks after release, you have published a set of related drafts in the order shown, without working it out yourself.

## Delivery

One pull request per step: seed data and "before" screenshots; library; detail page; Review and Activity; docs.

## Open questions

None.
