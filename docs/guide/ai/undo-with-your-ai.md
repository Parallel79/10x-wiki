# Undo with your AI

**Who this is for:** anyone who wants a saved change reversed, from the chat.
**Role needed:** Contributor or Admin on the memory bank.

## Before you start
- Your AI app is connected.
- Know roughly which change: "the one you just saved", "yesterday's sync of the board call".

## Steps
1. Ask: **"Undo the change you saved to Leadership about onboarding."**
2. Your AI finds it with `changes`, then shows you its summary, time and pages, and asks if it's the right one.
3. Say **yes** if it is.
4. Your AI calls `undo`.

## What you should see
- "Undone. The undo is change *id*."
- In the web app, the pages are back as before. History shows the undo as a new change, which can itself be undone.

## If it didn't work
- "Refused (conflict): Can't undo: later changes edited the same pages (*pages*). Undo those first, or edit the pages by hand. Nothing was changed."
- "Refused (already_undone): That change was already undone."
- "Refused (not_found): There is no such change in this memory bank. Use changes to find its id."
- "Refused (read_only): …" You're a Viewer there.
- More: [Undo](../troubleshooting/undo.md).
