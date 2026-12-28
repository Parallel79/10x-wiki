# Browse the company's skills

**Who this is for:** anyone who wants to see which skills their company approved, and what each one does.
**Role needed:** member. Every member of your 10x Wiki can read published skills.

## Steps
1. Select **Skills** in the left panel.
2. The **Library** shows each published [agent](company-agents.md) with the skills it uses under it. Skills that no agent uses are under **On their own**.
3. To find one, type in the search box and press Enter. It looks in the name, what it does and its "Use when" line. **Agents** shows the agents with their skills, **Skills** shows every skill in one list, and **All** goes back to both.
4. Select a skill's name to read it. For an agent, select **Open**.

![Skills: the library, with a search box, the All, Agents and Skills filters, an agent with the skills it uses, and the skills on their own](../images/skills-desktop.png)

## What you should see
In the library, a skill that several agents use shows under each of them. Select an agent's name to fold its skills away.

On a skill's page:
- **Instructions:** the skill's steps, as a formatted page. **SKILL.md, exactly as approved**, folded under them, shows the same file as text.
- Its files, in a list beside the steps: `SKILL.md`, its example requests (`tests.md`) and its reference files. Select one to read it. All but the first show as text, with their Markdown and front matter in colour.
- **About it:** the agents it's **Part of**, the requests it's for (**Use when**), the ones it isn't (**Not for**), the memory banks it **Reads**, and its **Owner**. An agent lists its **Skills** instead of what it's part of.
- **Versions:** each publish, roll back and retire, who did it and when.

If you're an admin of the skills bank, a skill's page also shows how many times an AI fetched it in the last 30 and 90 days (**Used**). The library also shows how many times an AI fetched each skill and agent in the last 30 days, and a **Needs attention** filter: the published ones that the [health check](check-skills-health.md) finds something wrong with.

## Good to know
- Drafts never show in the library. Only the skills bank's contributors and admins see drafts, under **Review**.
- Your AI picks a skill by its "Use when" line. If it picks the wrong one, tell the skill's owner.
- To use a skill, ask your AI for the task ([Use a company skill](use-a-company-skill.md)).

## If it didn't work
- "not published" beside a skill's name: the agent names a skill that isn't published. Tell the agent's owner. "an agent, not a skill": the agent names another agent, which its AI can't fetch as a skill.
- "Its skills couldn't be read just now": reload the page.
- "This 10x Wiki has no skills bank yet": an install admin hasn't made one ([Make the skills bank](make-the-skills-bank.md)).
- "No skills are published yet": the bank exists, but no admin has approved a skill.
- "There's no file by that name": the skill is published, but that file isn't part of it now. Select **Open** and choose from its files.
- "There's no published skill by that name": it isn't published, or it was retired.
