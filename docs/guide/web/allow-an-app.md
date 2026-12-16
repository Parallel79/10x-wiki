# Let an app change a memory bank

**Who this is for:** members whose AI app or Obsidian device was refused because it may only read a memory bank.
**Role needed:** Contributor or Admin on that memory bank.

When your AI can't save in a memory bank you can change, it says why and gives you a link: "To let it, the person opens …". The link opens the **Allow** page for that one app and that one memory bank. Nothing changes until you press **Allow**.

## Before you start
- The link your AI gave you. It starts with your 10x Wiki's address and contains `/account/connections/…/allow`.
- You're signed in to the web app as yourself. The link only works for you.

## Steps
1. Open the link. If you aren't signed in, sign in first.
2. Read the question: "Let it change this?" and "Let *app* (it calls itself *name*), connected *date*, change *memory bank*?" Check that's the app you were just using.
3. Press **Allow**. Or press **Cancel**.
4. Ask your AI to save again.

![The Allow page: "Let it change this?", naming the app by its address and the memory bank, with Allow and Cancel](../images/allow-desktop.png)

## What you should see
- **Allowed**: "*app* can change *memory bank* from its next request." An older connection may say "within the hour, when it next renews its access".
- Under **Connected apps**, the app's line lists that memory bank under what it may change.
- The audit log records it, as a change to what the app may reach.

## Good to know
- The link grants nothing by itself. Only your press of **Allow**, on this page, changes anything.
- It adds one memory bank. To change more at once, or to take one away, use [Change what an app may reach](change-what-an-app-may-reach.md).
- If the app may already change it, the page says **Already allowed**.

## If it didn't work
- **"That link doesn't work for you"**: the link is for another person's app, the connection has ended, or you can't change that memory bank yourself. "It's for the person whose app it is, and for a memory bank they can change." Check you're signed in as yourself. If you're a Viewer there, ask its admin for a contributor role.
- More: [Connecting your AI](../troubleshooting/connecting-your-ai.md).
