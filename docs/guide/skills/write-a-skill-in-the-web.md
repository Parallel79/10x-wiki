# Write a skill in the web app

**Who this is for:** anyone who writes down how the company does something, so everyone's AI can follow it.
**Role needed:** Contributor or Admin on the skills bank.

What you write is a draft. Nobody's AI uses it until an admin of the skills bank approves it. To write one with your AI instead, see [Propose a skill with your AI](propose-a-skill.md).

## Steps
1. Select **Skills**, then **New**, then **New skill**. To change a published skill, open it and select **Edit**.
2. Fill in:
   - **Name:** lowercase letters, digits and hyphens, such as `weekly-pipeline-review`. It can't change later.
   - **What it does:** one or two sentences: what it does, and when to use it.
   - **Use when:** the requests it's for. AIs read this line to pick a skill, so write it the way people ask.
   - **Not for:** requests that sound alike but need something else.
   - **Owner:** a member's email: who keeps it up to date.
   - **Reads:** the memory banks it uses, comma-separated (optional).
   - **The steps:** Markdown, kept exactly as you type it. Keep it under 500 lines.
   - **Example requests (tests.md):** two or more, each a `##` heading, with what should happen.
   - **Reference files** (optional): longer material the steps point to, in `references/`.
3. Say what you changed, then select **Save draft**.

## What you should see
- "Draft saved. Nobody's AI uses it until an admin of the skills bank approves it."
- The draft's review page: the whole skill (or, for a published skill, what changed), its checks, and a preview.
- Under **Skills → Review**, your draft.

## Good to know
- A skill whose file can't be shown as fields opens as text instead. Edit it as text; the checks are the same.
- If an admin sends your draft back, their comment shows at the top of the draft. Select **Edit**, fix it and save again.
- **Discard** removes the draft. Its history keeps it.

## If it didn't work
- "Not saved. Fix these, then save again." Each line says what to fix. What you typed is kept.
- "Not saved. Someone changed this draft since you opened it." Open the draft again and redo your change.
- "Only a contributor or admin of the skills bank can write a skill." Ask the skills bank's admin for a Contributor role.
