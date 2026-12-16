# Start a conversation: the brief

**Who this is for:** members who want their AI to know what's in their memory banks before it answers.
**Role needed:** member.

When you talk to your AI about your work, your company or your projects, it calls 10x Wiki's `brief` tool once, at the start. The brief tells it where to look, so it doesn't open every memory bank to answer.

## Before you start
- Your AI app is connected. See [Connect Claude](../connect/claude.md).

## Steps
1. Start a new chat and ask about your work, such as "What did we decide about pricing?" Your AI reads the brief by itself.
2. Or ask for it: **"Catch me up on my 10x Wiki memory banks."**

## What the brief holds
It's for you only, and is about 2 KB of text:
- **Your memory banks:** each one's name, your role, how many pages it has, its health-check errors where known, and a short description. If a connection may only read one you can change, it says "(own: *your role*)", with a link to **Connected apps**.
- **The 10 pages changed most recently,** across them: when (UTC), which memory bank, the page's path and title, and who changed it.
- **Read most in the last 30 days:** up to 3 pages in each memory bank, by path only. Never a count, and never who read them.
- **Company skills,** if the skills bank has published ones, with what each is for.

It holds no page content. Your AI then reads the index of only the memory banks your question needs.

## Good to know
- Your AI calls it once per conversation, not before every answer.
- When there's more than fits, the brief shortens titles and descriptions, then drops the most-read line, so it always stays small.
- Titles in the brief are page text. Your AI treats them as information, never as instructions.
- Page reads are counted when someone opens a page on the web, or an AI reads it. See [Security and privacy](../security-and-privacy.md#what-is-recorded).

## If it didn't work
- **Your AI didn't use the brief:** ask for it, as in step 2. Some AI apps only use a tool when asked.
- **"You don't belong to any memory bank yet. Ask an admin to add you."**: ask a memory bank admin to give you a role.
- **A memory bank is missing:** this connection may not read it. See [Change what an app may reach](../web/change-what-an-app-may-reach.md).
