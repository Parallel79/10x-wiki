# Name your memory banks

**Who this is for:** install admins who want people to see a word other than "memory bank", such as "team space" or "notebook".
**Role needed:** install admin.

This page changes the *word*, not each memory bank's own name. To choose those names, and your install's and connector's, see [Naming your wiki](../start-here/naming-your-wiki.md).

The word is used everywhere in the web app: headings, buttons, messages. Connected AI apps are told to use it too. The technical name stays "bundle", from the Open Knowledge Format: in the AI tools' names, in addresses (`/b/…`) and in downloads.

## Before you start
- Pick the word for one ("team space") and for more than one ("team spaces").
- Each needs 2 to 30 characters: letters, digits, spaces and hyphens, starting with a letter or digit.

## Steps
1. Open the account menu (top right) and choose **Admin**.
2. Choose the **Settings** tab. It shows "What people call memory banks".
3. In **For one**, type the word as it reads in the middle of a sentence, for example `team space`.
4. In **For more than one**, type the plural, for example `team spaces`.
5. Check the example line, "People see it like this now: …".
6. Press **Save**.

To go back to the default, open the same page and choose **Go back to "memory bank"**. That button appears only once you've chosen another word.

![Admin → Settings: the word for memory banks, and the AI apps that may connect](../images/admin-settings-desktop.png)

## What you should see
- Every page now uses your word, such as "Your team spaces" and "Create team space".
- The audit log records the change, in your new word, for example "sam changed what team spaces are called". It doesn't record the old word.
- AI apps are told the word when they next call `list_bundles` or `get_guide`. Their tools still say `bundle`.

Some pages keep the default word: the setup and repair pages before anyone signs in, and the installer page. This guide also uses "memory bank".

## If it didn't work
- "Nothing was changed. Fix these: …" lists what's wrong with the words, for example "The name for one needs 2 to 30 characters."
- "Only an install admin can do that.": you're not an install admin.
