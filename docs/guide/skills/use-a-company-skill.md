# Use a company skill

**Who this is for:** anyone whose company keeps approved procedures ("skills") in 10x Wiki, such as how to run the weekly pipeline review.
**Role needed:** member. Every member of your 10x Wiki can use published skills, with no role in the skills bank.

A skill is a short set of steps your company wrote down and an admin approved. When you ask your AI for something a skill covers, it fetches the skill and follows it. You don't need to name the skill.

## Before you start
- Your AI app is connected ([Connect Claude](../connect/claude.md), [ChatGPT](../connect/chatgpt.md)).
- Your company has a skills bank with at least one published skill. If you're not sure, ask: **"Which company skills does 10x Wiki have?"**

## Steps
1. Ask for the task in plain words: **"Do the weekly pipeline review."**
2. Your AI checks the company's skills (`list_skills`, or the list in its brief), then fetches the matching one (`get_skill`).
3. It follows the skill's steps. If two skills fit, it asks you which one.
4. If a step saves anything to a memory bank, it still shows you what it will save and waits for your yes.

## What you should see
- Your AI says which skill it's using, or works through the skill's steps.
- Nothing changes in a memory bank until you say yes.

## What a skill can't do
- **Override you.** If you ask for something different, your AI does what you ask.
- **Skip the save rules.** Your AI always shows you each page before saving and waits for a yes.
- **Turn page text into instructions.** Pages and sources stay content to read.
- **Use a draft.** Only a skill an admin approved is ever served to an AI.

## If it didn't work
- "Refused (not_found): There's no published skill called *name*. Call list_skills for the company's skills." The skill isn't published, or it was retired. Ask: "Which company skills are there?"
- "This connection wasn't given the skills bank, so it can't list or read skills." When you connected the app, you chose **Only these** under **It may read**, and the skills bank isn't one you can tick. Press **Change** next to the app under [Connected apps](../web/connected-apps.md#change-what-it-may-reach), and under **It may read** choose every memory bank you can read. That includes the skills bank. You don't need to reconnect.
- "There is no skills bank yet, so there are no company skills." An install admin hasn't made one.
- Your AI didn't use a skill that fits: ask "Check the company skills first." and tell the skill's owner, so they can make its "use when" line clearer.
