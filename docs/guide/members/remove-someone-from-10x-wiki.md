# Remove someone from 10x Wiki

**Who this is for:** install admins, when someone leaves the company or no longer needs access.
**Role needed:** install admin.

## Before you start
- If they're the only Admin of a shared memory bank, make someone else its Admin first.
- Their personal memory bank stays after removal. Decide whether someone should be given access to it ([Personal memory banks](personal-memory-banks.md)).

## Steps
1. Open the account menu → **Admin** → **People**.
2. Find the person.
3. Press **Remove** on their row.

## What you should see
- The banner "*email* was removed from this 10x Wiki." and "Their sessions have ended. Their personal memory bank stays."
- They're signed out of the web app, and every AI app connection they had stops working, at once.
- The audit log records "*you* removed *email* from the install".
- Pages they wrote stay, under their name in History.

## Good to know
- If ending their sessions fails, the banner says "They'll be signed out at their next request." Every request checks membership, so they can't use 10x Wiki either way.
- To let them back in, [invite them](invite-someone.md) again and give their roles again. Their personal memory bank is still there.
- Removing someone here doesn't remove them from Cloudflare. To free a Zero Trust seat, an admin of the Cloudflare account can remove them in Zero Trust.

## If it didn't work
- "You can't remove yourself. Ask another install admin."
- "This 10x Wiki needs at least one install admin. Make someone else an admin first."
- More: [Members and memory banks](../troubleshooting/members-and-memory-banks.md).
