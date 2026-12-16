# Troubleshooting

Find the exact message you see. Each entry says where it appears, why, and what to do. Use your browser's search (Ctrl+F, Cmd+F on a Mac) to find the message's first few words.

Two rules hold for almost every message:
- **"Nothing was saved" or "Nothing was changed" means just that.** 10x Wiki refuses a whole change rather than do part of it.
- **In the web app, your text is kept** when a save fails. Don't close the tab until it's saved or copied.

AI apps report 10x Wiki's refusals as "Refused (*code*): *message*". The code is in brackets in each entry, where there is one.

| Where it happened | Page |
|---|---|
| Signing in to the web app | [Signing in](signing-in.md) |
| Connecting Claude, ChatGPT or another AI app | [Connecting your AI](connecting-your-ai.md) |
| Opening a memory bank or page; "no access" | [Reading and access](reading-and-access.md) |
| Saving, editing, creating or deleting a page; filing a source | [Saving and editing](saving-and-editing.md) |
| Undo | [Undo](undo.md) |
| Inviting people, roles, creating memory banks, settings | [Members and memory banks](members-and-memory-banks.md) |
| Download everything, clone links, restore | [Download and restore](download-and-restore.md) |
| The setup page, repair, the installer, updates, Admin → Health | [Setup, install and health](setup-install-and-health.md) |
| The 10x Wiki Sync plugin in Obsidian | [Obsidian sync](obsidian-sync.md) |
| A memory bank's Health tab, or a health check through your AI | [Check a memory bank](../ai/check-a-memory-bank.md#if-it-didnt-work) |

## Most common
| Message starts with | Go to |
|---|---|
| "*email* isn't a member of this 10x Wiki" | [Signing in](signing-in.md#not-a-member) |
| "Sign-in is not set up yet" | [Signing in](signing-in.md#not-set-up) |
| "Sign-in didn't work" | [Signing in](signing-in.md#sign-in-didnt-work) |
| "You don't have access to that memory bank, or it doesn't exist" | [Reading and access](reading-and-access.md#no-access) |
| "You can read this memory bank but not change it." | [Reading and access](reading-and-access.md#read-only) |
| "There's no page …" / "There is no page …" | [Reading and access](reading-and-access.md#no-such-page) |
| "Not saved. *Who* changed this page …" / "Refused (stale)" | [Saving and editing](saving-and-editing.md#stale) |
| "Can't undo: later changes edited the same pages" | [Undo](undo.md#conflict) |
| "Refused (not_signed_in)" | [Connecting your AI](connecting-your-ai.md#not-signed-in) |
| Admin → Health shows a problem | [Setup, install and health](setup-install-and-health.md#health-checks) |

## Still stuck
1. Ask your install's admin. They can open **Admin → Health**.
2. Check Cloudflare's status at [cloudflarestatus.com](https://www.cloudflarestatus.com). 10x Wiki runs on Cloudflare.
3. Install admins can ask Parallel79 for help.
