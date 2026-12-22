# Naming your wiki

**Who this is for:** the person installing 10x Wiki, and install admins about to create memory banks. Read it before you type any name.
**Role needed:** none to read it. Naming the install needs the Cloudflare account; naming a memory bank needs an install admin.

Three different names are involved. People mix them up, and then every "save this to ___" is a guess. Pick all three on purpose, before you set up.

## The three names

| Name | What it's for | Where it shows up | Change it later? |
|---|---|---|---|
| **Install name** (the Worker's name) | Your 10x Wiki's address | Only in the address: `name.your-account.workers.dev` | **Treat it as permanent.** Sign-in, every AI connection and the Obsidian plugin use the address, and the install's storage is named after it. |
| **Connector label** | What *you* call 10x Wiki inside your AI app | In your AI app's list of connectors. Some apps, such as Claude Code, also put it in front of each tool's name. | It's your AI app's setting, not 10x Wiki's. **Check before relying on this:** whether your app lets you edit it. If not, remove the connector and add it again. |
| **Memory bank name** | The one people say: "save this to Sales" | The web app, your AI's answers, download folders, the audit log | **No.** There's no way to rename a memory bank yet, with or without pages in it. |

Not the same as these: the *word* for memory banks, such as "team space". An install admin can change that word at any time ([Name your memory banks](../install/name-your-memory-banks.md)).

## Why it matters
Your AI picks a memory bank by its name. It reads the list of names you can use, then matches what you said. Your colleagues do the same when they hear you. If a name sounds like another name you already use, the AI or a colleague picks the wrong one.

**An example.** A team calls its install `wiki`, names the connector "Wiki", and names its main memory bank "Wiki" too. They also keep notes in another app they call "the wiki". Now "Save this to the wiki" could mean the memory bank, any memory bank on that connector, or the other app.

With better names, the install is `acme-memory`, the connector is "Acme company memory", and the memory banks are "Playbook" and "Leadership". "Save this to Playbook" can only mean one thing.

Your AI always shows you what it will save, and where, and waits for your yes. Read the memory bank's name before you say yes.

## Choosing a good memory bank name
- **Short.** One or two words.
- **Easy to say aloud.** Try it in "save this to ___".
- **Clearly unlike every name you already use:** people, products, projects, clients, AI assistant names, and other memory banks.
- **Not a near-homophone or a one-letter variant** of another name: not "Sales" and "Sails", not "Ops" and "Op".
- **Not an everyday word** you also use in requests, such as "brain", "notes", "memory" or "wiki". "Save these notes to Notes" is a guess.
- **Stable.** Describe what it holds ("Product"), not this quarter's project. You can't rename it later.

Each memory bank also gets a line on what goes in it and who it's for. Your AI reads those too, so make them specific.

## A pairing tip
Give the connector a plain, descriptive label, such as "Acme company memory". Give each memory bank a distinct one-word name, such as "Playbook". Then the connector and the memory banks never blur.

The install name only needs to be a clean address. Lower-case letters, digits and dashes, such as `acme-memory`.

## Before you set up
1. List the names you already say in your AI chats: people, products, projects, clients, assistants, other apps and other memory banks.
2. Say each candidate memory bank name out loud in "save this to ___".
3. Check it doesn't sound like anything on your list, or like another candidate.
4. Choose the install name first, because it can't be changed: you type it in [Install from GitHub](../install/install-from-github.md), step 6.
5. Write the connector label down, so everyone in the company uses the same one.

## If you already picked a bad name
- **A memory bank's name.** You can't rename it. You can:
  - make a new memory bank with a better name ([Create a memory bank](../members/create-a-memory-bank.md)) and ask your AI to copy the pages across. Nothing is moved by itself;
  - stop each AI app from reading the old one: in [Change what an app may reach](../web/change-what-an-app-may-reach.md), choose **Only these** and leave it unticked. Then that app can't pick it;
  - take people off the old one ([Remove someone from a memory bank](../members/remove-someone-from-a-memory-bank.md)). A memory bank can't be deleted yet.
- **The connector label.** Change it in your AI app, if it lets you. Otherwise remove the connector and add it again: you sign in again, and choose what it may reach again. **Check before relying on this:** how your AI app does it.
- **The install name.** Keep it. Never delete the Worker to start again under a new name: deleting a Worker deletes its members, roles and audit log.

## Next
- [Install from GitHub](../install/install-from-github.md)
- [Create a memory bank](../members/create-a-memory-bank.md)
