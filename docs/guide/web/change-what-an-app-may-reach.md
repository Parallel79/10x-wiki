# Change what an app may reach

**Who this is for:** members whose AI app or Obsidian device should read or change more, or less, than when they connected it.
**Role needed:** member of this 10x Wiki. You change only your own apps. An install admin can't change them for you.

Each AI app and Obsidian device has its own **reach**: the memory banks it may read, and the ones it may change. You chose it when you connected. Change it here any time, without reconnecting. It can never do more than you can.

## Before you start
- The app is listed under **Connected apps**. If it isn't, it isn't connected: see [Reconnect](../connect/reconnect.md).

## Steps
1. Open the account menu (your initial, top right) → **Connected apps**.
2. Press **Change** next to the AI app or Obsidian device. The page asks "What may *app* reach?"
3. Under **It may read**, choose one:
   - **Every memory bank you can read, and any you're added to later**;
   - **Only these, and those it may change**, then tick each one.

   The skills bank, if there is one, is last in the list, marked "the company's skills: read only". Tick it to let an AI app use the company's skills. Obsidian devices aren't offered it.
4. Under **It may change**, tick each memory bank it may save to. Only memory banks you can change yourself are listed. "Its changes are saved as yours, and everyone in that memory bank sees them."
5. Press **Save**. Or press **Cancel**.

![The Change page: "What may claude.ai reach?", with It may read and It may change, and Save and Cancel](../images/change-reach-desktop.png)

## What you should see
- **Saved.** "It applies to the app's next request." You don't need to disconnect or reconnect.
- An app connected before this was possible may say "It applies within the hour, when the app next renews its access."
- **Nothing changed.** "It may reach what it could before.", if you saved the same choice.
- The app's line under **Connected apps** shows what it may now read and change.
- The audit log records it, for install admins: "*you* changed what *app* may reach: may now change *memory bank*".

## Good to know
- **A higher role doesn't help.** If your AI says it can only read a memory bank you can change, this is the fix, not a new role.
- **A new memory bank:** when you make one, your AI apps are offered it straight away. See [Create a memory bank](../members/create-a-memory-bank.md). Obsidian devices are changed here.
- **One memory bank at a time:** your AI may give you a link to let it save in one memory bank. See [Let an app change a memory bank](allow-an-app.md).

## If it didn't work
- **"Not found." and "That connection isn't one of yours, or it has ended."** when you open Change: it was disconnected, or it's someone else's.
- **"Not changed."** after **Save**, with the reason under it: it ended while the page was open, or your 10x Wiki refused the change. Nothing changed. Go back to Connected apps and try again.
- "This connection was made before you could choose what it reaches.": disconnect it and connect it again.
- A memory bank you ticked to change isn't ticked when you look again: you can only read it now, so your app can't change it either. Ask its admin for a contributor role.
- More: [Connecting your AI](../troubleshooting/connecting-your-ai.md).
