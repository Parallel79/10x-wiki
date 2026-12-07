# Troubleshooting: undo

On the web, these appear as **Not undone.** followed by the message.

<a id="conflict"></a>
### "Can't undo: later changes edited the same pages (*pages*). Undo those first, or edit the pages by hand. Nothing was changed."
- **Why:** undo would wipe out a later change. 10x Wiki refuses rather than lose it.
- **Fix:** in History, undo the later change that touched those pages first, then this one. Or edit the pages by hand.

<a id="already-undone"></a>
### "That change was already undone."
- **Fix:** nothing to do. To bring the change back, undo the undo.

### "That change only added sources, regenerated the index or recorded a membership change; there is nothing to undo."
- **Why:** there are no pages to put back. To reverse a role change, [change the role](../members/change-a-role.md) back.

### "There is no such change in this memory bank. Use changes to find its id."
- **Why:** (AI) the change id is wrong, or belongs to another memory bank.
- **Fix:** ask your AI to list recent changes first ([See what changed](../ai/see-what-changed.md)).

### "You can read this memory bank but not change it. Ask its admin to make you a contributor."
- **Why:** undo needs Contributor or Admin.
