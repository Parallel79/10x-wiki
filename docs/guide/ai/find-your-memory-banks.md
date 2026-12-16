# Find your memory banks

**Who this is for:** members who want their AI to know where to look or save.
**Role needed:** member.

## Before you start
- Your AI app is connected.

## Steps
1. Ask: **"Which 10x Wiki memory banks can I use, and what's my role in each?"** Your AI uses `list_bundles`.
2. When you ask for something later, name the memory bank: "…in Leadership".

## What you should see
- One line per memory bank: its name, its id (such as `artifacts:b-1a2b3c4d`), your role, its description and who it's for.
- Only the memory banks this connection may read. When you connected, you chose what the app may reach: a memory bank you left out isn't listed, even if you belong to it.
- Where you can change a memory bank but this connection may only read it, the role says so: "viewer through this connection (own role: contributor)". Your AI also says how to let it save there: open the link it gives you (the Allow page) or **Change** under [Connected apps](../web/connected-apps.md#change-what-it-may-reach). A higher role won't help.
- Your personal memory bank, "Personal (*your email*)". It's made the first time you list them, if it didn't exist yet.
- If you have none: "You don't belong to any memory bank yet. Ask an admin to add you."

## Good to know
- Your AI only ever sees memory banks you have a role on, and only those this connection may read.
- The company's skills bank isn't listed here. Your AI reaches it with `list_skills`: see [Use a company skill](../skills/use-a-company-skill.md).
- Viewer means your AI can read but not save there. If it needs to save, ask a memory bank admin to make you a Contributor.

## If it didn't work
See [Connecting your AI](../troubleshooting/connecting-your-ai.md).
