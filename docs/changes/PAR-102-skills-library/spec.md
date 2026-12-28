# Spec: Skills library redesign (PAR-102)

From [intent.md](intent.md) and its three mocks (Library, One skill, Review queue; 1280px, attached to the ticket). The mocks show no phone layout, Activity tab, agent page or Versions tab. This spec says what those do.

"Bank admin" and "contributor" are roles in the skills bank. "Viewer" is every other member.

## Requirements

### Library (`/skills`)

- **R1.** Each published agent has one card, open on arrival, A to Z. Its header shows the name, an **Agent** chip, the description, the number of skills, the memory banks it reads, and an **Open** link to its page.
- **R2.** Under the header is one row per skill the agent names, in the agent's own order: name (a link), description, version.
- **R3.** A skill named by several agents shows under each of them. A published skill no agent names shows once, under **On their own**.
- **R4.** A name in an agent's list that isn't a published skill shows as "not published", with no link. It never says whether a draft exists. (As built: the name of a published agent says "an agent, not a skill", since "not published" would be untrue.)
- **R5.** Descriptions are cut to one line on a wide screen and two on a narrow one, by CSS only. The full text is in the page and on the skill's own page.
- **R6.** Bank admins also see uses in the last 30 days, on each skill row and agent header. An agent's number is its own fetches, not the sum of its skills'. Nobody else gets a count, in the page or its source.
- **R7.** Search (`?q=`) matches name, description and "Use when". Every word must match; case and accents don't matter. A matching agent shows with all its skills. A matching skill shows under its agents, with only the matching rows.
- **R8.** Filters (`?show=`) are links: **All**; **Agents** (cards only for agents, no "On their own"); **Skills** (each skill once, in one list, naming its agents); **Needs attention** (bank admins: published items the skills health check lists). Search and a filter combine. No result says so and links to All.
- **R9.** **New** is a menu for contributors and bank admins: New skill, New agent, Import a pack. The addresses don't change.
- **R10.** The line under the title counts what is published: "4 agents and 12 skills published."
- **R11.** Files never show in the library.

### Skill or agent page (`/skills/s/<name>`)

- **R12.** Breadcrumbs are Skills / agent / name when exactly one published agent names the skill. Otherwise they are Skills / name.
- **R13.** Two tabs: **Instructions** (default) and **Versions** with its number of versions (`?view=versions`). A retire is listed there but isn't counted as a version.
- **R14.** Instructions lists every published file, with `references/` as a group. Each is a link (`?file=<path>`) and the current one is marked. The main file is rendered and sanitised as today; other files show as coloured text, as today. "Exactly as approved" stays, folded, under the main file.
- **R15.** An unknown, draft-only or malformed `file` answers 404 and reveals nothing about drafts.
- **R16.** Facts: **Part of** (every agent that names it), Use when, Not for, Reads, Owner. An agent has **Skills** (links) in place of Part of. Bank admins also see "Used: N in 30 days · N in 90".
- **R17.** Contributors and bank admins get **Edit**, or **Open its draft** when one is open. Bank admins get a ⋯ menu with **Roll back** and **Retire**, each with today's confirm step.

### Review (`/skills/review`, was Drafts)

- **R18.** Every open draft is listed exactly once. Today the list silently stops at 50.
- **R19.** Drafts are grouped by agent, in this order: agents with an open draft, then published agents that name a drafted skill, then **On their own**. Agents are A to Z within each kind. An agent's open draft, not its published version, says which skills it names. A skill several agents name goes in the first of those groups.
- **R20.** In a group, skills come first, in the agent's own order, then the agent's draft. Rows are numbered. So approving from the top never publishes an agent before a skill it needs, across groups too.
- **R21.** An agent's draft shows "Waits for <names>" while it names a skill that isn't published but has an open draft. It shows "Needs <names>: not published, and no draft" when there's no draft either. A skill that is already published is never waited for.
- **R22.** This blocks nothing. The row's button still opens the review, and approval rules don't change.
- **R23.** Each row keeps what Drafts shows today: new or changes a published one, errors, warnings, sent back, authors.
- **R24.** A group with an agent's draft shows "N of M skills published", from what is published now.
- **R25.** Contributors see this tab as they see Drafts today. Viewers don't, and are refused at its address.

### Activity (`/skills/activity`, was History and Health)

- **R26.** Bank admins see **Needs attention** first: today's Health findings, with the same words and links. Then **History**: today's list of changes. Contributors see History only. Viewers are refused.
- **R27.** If the health check fails, the page says so and still shows History.

### All of it

- **R28.** `/skills/drafts`, `/skills/history` and `/skills/health` refuse whoever they refuse today, then redirect to the new address.
- **R29.** Everything works with JavaScript off: menus are `<details>`, search is a GET form, filters and tabs are links. With JavaScript, Esc or a click outside closes a menu, as in the account menu.
- **R30.** Strict CSP unchanged: no inline script or style. Layout follows container queries. At 390px nothing scrolls sideways except code. Every new control is at least 44px high (`.btn.small` is 36px, so new controls don't use it).
- **R31.** No page here adds to a skill's use count.
- **R32.** Interfaces, adapters, MCP, the brief, CATALOG.md, the skill format, permissions and approval rules don't change. Core gains one read, `agentUses`, and nothing else (approved 27 December 2026, step 2; see Speed below).

## Design

**Where an agent's skills come from.** CATALOG.md and `listSkills` don't hold an agent's skills or what it reads. The web app gets them from each published agent's `AGENT.md`, through one new core read, `agentUses(principal, names)`. It has the same access check as `readSkill`, made once for all the agents, reads only their `AGENT.md` files, and counts no use. If one agent can't be read, its card says so, and the page says "On their own" may be incomplete.

**Grouping is plain functions** in a new file with no I/O, tested without a Worker: library groups, search and filter, review order, waits, and which agents a skill is part of.

**Tabs.**

| Person | Tabs |
|---|---|
| Viewer | Library |
| Contributor | Library, Review N, Activity |
| Bank admin | Library, Review N, Activity, Members |

**Differences from the mocks**

| Mock | Here | Why |
|---|---|---|
| "0 of 2 skills approved" | "N of M skills published" | An approved draft is gone, so nothing records how many of a set were approved. This is true at any moment and still counts up. |
| No Members tab | Members stays, for bank admins | It is their way to give roles in the bank. |
| Uses, or what it reads, in an agent's header | What it reads for everyone; uses too for bank admins | The mock's cards differ from each other. |
| Three agents | Whatever is published | The live bank has grown since. |

**What leaves the library:** the Owner column (on the skill's page), the Published date (Versions tab), 90-day uses (the skill's page) and the sentence naming your role. The rest of today's screens is kept.

**Unchanged:** the editor, the diff review, Import's own page, making the bank, and all form checks (D52).

**A small bug on this path:** rolling back a skill's only publish returns to `/skills` with no message, because its banner is missing. Step 3 adds it.

## Acceptance checks

| Check | How | Covers |
|---|---|---|
| A1. Every published agent and standalone skill shows once in its place; shared skills under each agent | Automated, on both adapter sets; then the live library compared with `list_skills` | R1–R4, R10 |
| A2. Every skill in an agent links to its page, every file opens from its skill, no file name is in the library | Automated: follow each link | R2, R11, R14, R15 |
| A3. Five related drafts (four skills, one agent) show in approval order. Approving from the top, no agent is ever published before its skills | Automated: approve in the order shown, checking after each. Repeated with a skill two agents share | R18–R22, R24 |
| A4. A viewer sees no draft, count, Review or Activity, in the page source or at old and new addresses. A contributor sees no count or Needs attention | Automated, for each role | R4, R6, R8, R25–R28 |
| A5. Search and filters, together and alone | Automated | R7, R8 |
| A6. JavaScript off: menus, search, filters, tabs, files, roll back | Playwright with scripts off, on the seeded app | R9, R13, R17, R29 |
| A7. 1280px and 390px, light and dark: no sideways scroll, controls 44px or more | Playwright measures both; screenshots beside the mocks | R5, R30 |
| A8. Opening every page leaves use counts as they were | Automated | R31 |
| A9. The diff touches nothing under `packages/interfaces`, `packages/adapters` or `packages/surfaces/mcp`, and in `packages/core` only `agentUses` | `git diff --stat` | R32 |

The intent's "today: 4 agents and 1 standalone skill" is out of date: on 27 December 2026 `list_skills` returned 6 agents and 18 skills. A1 compares with whatever is live that day.

## Concerns

- **Speed.** The library reads each agent's file on every load, and Artifacts reads are slow: D177 measured about 0.66 s a page, one at a time. Reads run in parallel, together with the usage counts that today wait their turn. Step 2 measures `/skills` before and after on live Artifacts. If the new page is more than 1 second slower, I stop and ask. **It was:** with `readSkill` for each agent, a viewer's page took 1.2 s longer, because each call also read the catalog and the skill's file list. Shahed chose a small core read over accepting it. With `agentUses` a viewer's page takes 0.43 s longer and an admin's 0.17 s (D182). Keeping agents' skills in the catalog would be quicker still, but the intent rules it out. Caching across requests is ruled out by spec 7.1.
- **Permissions and privacy.** No new access. An agent's file is already readable by every member. R4 and R15 keep drafts hidden. Counts stay with bank admins (D148).
- **Security.** Search text and file names from the address are escaped. `file` goes through core's own path check. No new form or POST route.
- **Compatibility.** Old addresses redirect. The skill, edit, draft, new and import addresses don't change.
- **Docs.** CI requires guide changes in the pull request that makes a page untrue (D161), and spec changes with their decision (D159). So steps 2 to 4 each carry their own docs, and step 5 is the final pass. See the plan.
- **Licence and dependencies.** Nothing new.
- **Public repo.** The mocks show real skill names and an email address, so they stay in Linear. Sample data uses invented names.

## Questions for Shahed

None blocks the design. Approving accepts these:

1. "N of M skills published" in place of the mock's "0 of 2 skills approved".
2. Members stays as a tab for bank admins.
3. The library shows 30-day uses only; 90-day uses are on the skill's page.
