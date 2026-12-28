# Company agents

**Who this is for:** anyone whose company keeps agents in the skills bank, and the contributors and admins who write them.
**Role needed:** member to use one; Contributor or Admin on the skills bank to write one; Admin to publish one.

An agent is a role your AI takes on for a kind of request, such as a deal desk that prices deals. It says what the role is for, how it works, and which company skills it uses. An admin approves it the same way as a skill. Nothing runs an agent on a schedule: it acts only in the conversation where you ask for it.

## Use an agent
1. Ask for the role's work in plain words: **"Deal desk: review this deal for Acme."**
2. Your AI checks the company's skills and agents (`list_skills`), fetches the agent (`get_agent`), then fetches each skill it names (`get_skill`).
3. It works as the agent describes. It still shows you each page before saving and waits for your yes.

## Write an agent in the web app
1. Select **Skills**, then **New**, then **New agent**.
2. Fill in the same fields as a skill ([Write a skill in the web app](write-a-skill-in-the-web.md)), plus **Skills it uses**: published skills' names, comma-separated.
3. Write its **Purpose and instructions**, then **Save draft**.

An admin reviews and publishes it like a skill ([Review and publish a skill](review-and-publish-a-skill.md)). Roll back and retire work the same way.

With your AI instead: ask it to write the agent with you and propose it. It sends an `AGENT.md` in place of a `SKILL.md`.

## What you should see
- In the library, the agent with an **Agent** label and its skills under it. Its page lists its **Skills**, each a link.
- When a draft names a skill that isn't published, a warning: "metadata.skills names "…", but no skill of that name is published."
- **Skills → Activity**, under **Needs attention**, lists a published agent whose skill was retired.

## Good to know
- A name is a skill or an agent, never both. A draft with the other main file changes which it is when it's approved.
- An agent is a folder in the skills bank, like a skill, with `AGENT.md` in place of `SKILL.md`.

## If it didn't work
- "*name* is an agent, not a skill: call get_agent for it." Your AI asked for it with the wrong tool. It usually corrects itself; if not, ask it to use get_agent.
- "There's no published agent called *name*." It isn't published, or it was retired.
