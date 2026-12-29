# Intent: Pressing Roll back twice on a published skill undoes itself ([PAR-107](https://linear.app/parallel79/issue/PAR-107))

The ticket as it stood when the owner asked for the fix, on 2026-12-29. Size: small | Risk: high (changes a core function's input)

## Problem

Roll back on a skill's page undoes whatever happened to the skill last. If the confirm form is sent twice (a double press, or the browser's Back button and confirm again), the second one undoes the first. The skill ends up with the content the admin wanted to remove, as a newer version, and the message still says "Rolled back."

Two admins rolling back at about the same time get the same result.

**Evidence:** found while preparing PAR-106 on 2026-12-28. Rolling back a roll back is by design and tested (SKT13). What's missing is a check that the admin acts on the state they saw. No user has reported it.

## Suggested fix

Do what Bring back does (PAR-106, D187): the form carries the id of the change the admin saw, and core refuses if the skill has changed since. Rolling back twice on purpose, each time from a fresh page, still works.

It needs a small change in core, so it needs approval. Retire has a milder form of this: an old page can retire a version the admin never saw.
