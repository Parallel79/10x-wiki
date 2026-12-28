# Import a skill pack

**Who this is for:** contributors and admins of the skills bank who have skills as files, such as a pack from a consultant or another company's template.
**Role needed:** Contributor or Admin on the skills bank. Only an admin of the skills bank publishes what you import.

A skill pack is a zip of skill folders. Each folder holds a `SKILL.md` (or an agent's `AGENT.md`), and usually `tests.md` and a `references/` folder. Importing turns every skill in the zip into a draft. Nothing is published, and nobody's AI uses a skill until an admin approves it.

## Import a pack
1. Select **Skills**, then **New**, then **Import a pack**.
2. Choose the zip file.
3. If the pack's skills name an owner who isn't in your 10x Wiki, type a member's email under **Owner for skills whose owner isn't a member**. Only that line of each skill changes.
4. Select **Import as drafts**.

## What you should see
- "*N* drafts imported.", then each draft with a link to its review, and its number of warnings.
- **Not imported:** each skill left out, with why. For example, a check failed, or a draft of it is already open.
- **Files left out:** files a skill can't hold, such as a script, each with why.
- Under **Activity**, in **History**, one change: "import: *the zip's name* (*N* drafts)".

An admin then reviews each draft as usual ([Review and publish a skill](review-and-publish-a-skill.md)). You're the drafts' author, so you can change them first ([Write a skill in the web app](write-a-skill-in-the-web.md)).

## Good to know
- The skill folders can sit anywhere in the zip. Files outside every skill folder, such as the pack's README, are ignored. So are hidden files and `__MACOSX`.
- A skill that's already published arrives as a draft that changes it. The review shows what's different.
- A zip can hold up to 100 skills and be up to 32 MB. Import a bigger pack in parts.

## If it didn't work
- "This zip holds no skill: …" No folder in it has a `SKILL.md` or `AGENT.md`. Check that you zipped the skill folders, not their parent's parent.
- "metadata.owner (…) isn't a member of this 10x Wiki." Import again and give an owner, or [invite the owner](../members/invite-someone.md) first.
- "A draft of *name* is already open." Finish or discard that draft, then import the pack again. The skills that were imported stay as they are.
- "That zip is larger than 32 MB." Split the pack into smaller zips.
