# Propose a skill with your AI

**Who this is for:** anyone who wants a new company skill, or a change to one, written with their AI.
**Role needed:** Contributor or Admin on the skills bank. An admin of the skills bank approves it in the web app before anyone's AI uses it.

## Before you start
- Your AI app is connected, and its connection was given the skills bank when you connected it.
- Know the task the skill is for, when it should be used and when not, and who owns it (a member's email).

## Steps
1. Ask: **"Help me write a company skill for the weekly pipeline review. Propose it to 10x Wiki when we're done."**
2. Your AI drafts the skill with you: its `SKILL.md` (name, description, when to use it, when not, the owner, the steps) and a `tests.md` with at least two example requests.
3. It shows you every file in full and asks if it may propose it.
4. Say **yes**. Your AI calls `propose_skill`.
5. Tell the skills bank's admin it's waiting, if they don't already check.

## What you should see
- "Saved as a draft. An admin of the skills bank must approve it in the web app before anyone's AI uses it."
- Any warnings the checks found, such as "tests.md has fewer than two example requests" or a skill it overlaps with. Warnings don't stop the draft; the admin reads them before approving.
- In the web app, under **Skills → Drafts**, the draft with its checks.

To change your draft, ask your AI to change it and propose it again: the new draft replaces the old one. If an admin sent it back, your AI sees the comment in the draft.

## If it didn't work
- "Refused (bad_format): Nothing was saved. Fix these: …" Each line says what to fix. Ask your AI to fix them and propose again.
- "Refused (stale): …" Someone changed the draft since your AI read it. Ask your AI to list the skills again and redo its change.
- "Refused (read_only): …" or "(no_access)": you're a Viewer on the skills bank, or your connection only reads it. Ask the skills bank's admin for a Contributor role.
