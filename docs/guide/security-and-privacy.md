# Security and privacy

Who can see what, where your data lives, and what is recorded. For everyone. Install admins should read all of it.

<a id="where-data-lives"></a>
## Where your data lives
- 10x Wiki runs in **your company's own Cloudflare account**. Pages, sources, history, the member list and sign-in sessions are all stored there.
- Pages and sources are stored in Cloudflare Artifacts.
- **Nobody backs it up for you.** The only copy outside Cloudflare is the zip an install admin makes with [Download everything](export/download-everything.md). Your company keeps that zip, and is responsible for it.
- Whoever runs the Cloudflare account can change or delete anything in it directly, outside 10x Wiki. Keep that account's access tight.

<a id="what-leaves"></a>
## What leaves your Cloudflare account
- **Sign-in:** Cloudflare Access checks who someone is, with a code it emails them, or with Google if your company turned it on.
- **Your AI app:** whatever your AI reads from 10x Wiki goes to that AI's company (Anthropic, OpenAI or another), under your agreement with them.
- **Version check:** if the install was made with the installer, Admin → Health asks the installer's address for the newest version number, at most every six hours. The request carries no content.

<a id="who-sees-what"></a>
## Who can see what
| Who | What they can see |
|---|---|
| A member with a role on a memory bank | That memory bank's pages, sources and history. |
| A member with no role on a memory bank | Nothing. They can't even tell it exists. |
| The owner of a personal memory bank | Their own. |
| An install admin | The member list, every memory bank's name and members, and the audit log. **Not** the content, until they give themselves a role, or download everything. |
| Every member | The company's published skills, in the skills bank. Drafts only if they're a contributor or admin of the skills bank. |

<a id="admins-and-content"></a>
### Install admins and content
An install admin has no role on a memory bank just for being an admin. But an install admin **can**:
- give themselves (or anyone) a role on any memory bank, including a personal one;
- download everything, which includes every memory bank, personal ones too.

Both are visible:
- A role given on a shared memory bank shows in that memory bank's history, which its members can see, and in the audit log.
- A role given on a personal memory bank, and every download, shows in the install's audit log. The owner isn't told each time.

<a id="skills-bank"></a>
### The skills bank
- **Published skills are for everyone.** Every member reads them, and so does their AI, if its connection was given the skills bank.
- **Publishing needs a person's yes.** An AI can only propose a draft. An admin of the skills bank approves it in the web app before anyone's AI uses it. No tool can approve or publish a skill.
- A skill is instructions to an AI, but it never overrides what the person asks, or the rules for saving.
- Publishing, rolling back and retiring a skill are in the audit log. See [Company skills](skills/use-a-company-skill.md).

<a id="personal-memory-banks"></a>
### Personal memory banks
A personal memory bank is like a work inbox: private from other members, but it belongs to the company. Its description in the app says so. See [Personal memory banks](members/personal-memory-banks.md).

<a id="what-is-recorded"></a>
## What is recorded
- **History:** every change to a memory bank, with who made it, when, and how (from an AI, from the web, or a membership change). See [See history](web/see-history.md).
- **Audit log:** every invite, role change, removal, memory bank creation, download, clone link, restore and setting change, every change to what a connection may reach, and every skill published, rolled back or retired. Install admins read it in **Admin → Audit log**. It's kept for the life of the install.
- **Page reads:** how many times each page was opened on each day, for the last 30 days. It's counted when you open a page on the web, or your AI reads it. It never records who read it or at what time. Your AI's brief uses it to name a memory bank's most-read pages, with no numbers.
- History and the audit log are a record for people to read. They are **not tamper-proof**: someone with the Cloudflare account could change them.

<a id="removal-isnt-erasure"></a>
## Removing isn't erasing
Deleting a page or removing a source takes it out of the memory bank, but **history keeps it**. Anyone with a role on the memory bank can still find it there, and it's in every download. 10x Wiki has no way to erase something from history today.

<a id="sign-in"></a>
## Sign-in and sessions
- People sign in with a code emailed by Cloudflare Access, or with Google if an admin [turned it on](install/sign-in-with-google.md). 10x Wiki has no passwords. From Google it gets the email address only, and it never sees the Google client secret: that stays in Cloudflare.
- A web session lasts 30 days. An AI app's connection lasts 30 days.
- Removing someone from 10x Wiki ends their web session and AI connections at once.
- **Shared computers:** Sign out ends the 10x Wiki session and Cloudflare's remembered sign-in in that browser, so the next person has to prove who they are. It can't sign anyone out of Google: do that too if you used it. Without Sign out, Cloudflare remembers a sign-in for up to 24 hours. See [Sign in and out](web/sign-in-and-out.md).

<a id="ai-access"></a>
## What your AI can do
Your AI acts as you. It can do what your role allows, in the memory banks you have, and nothing more. Every change it makes is recorded under your name, marked as from an AI. You can [undo](web/undo-a-change.md) it.

**You choose what each AI app may reach.** When you connect it, you choose which memory banks it may read and which it may change. By default it reads every memory bank you can read and changes only your personal one. It can never do more than your own role allows. Change it any time under [Connected apps](web/connected-apps.md#change-what-it-may-reach). No one else can change what your apps may reach. An install admin can only disconnect them.

**Only allowed AI apps can connect.** Install admins choose the addresses AI apps may connect from: see [Allow an AI app](members/allow-an-ai-app.md).

An AI app is never asked to grant access: member and role changes are in the web app only. A link your AI gives you to let it save somewhere grants nothing until you confirm on the page.

<a id="secrets"></a>
## Tokens and secrets
- The Cloudflare API token used for setup or install is used once. The setup page tells you to delete it in Cloudflare afterwards. Do that.
- 10x Wiki keeps the sign-in app's client secret as a Cloudflare secret. Nobody types it.
- Never paste a token, password, client secret or emailed code into an AI chat. Type it only into the 10x Wiki or Cloudflare page that asks for it.
