# For AI agents: how to guide a person through 10x Wiki

This page is for an AI agent (Claude, ChatGPT or another) helping a person use 10x Wiki. Follow it whenever you give someone steps from this guide. Index of every page: [llms.txt](llms.txt). Every page in one file: [llms-full.txt](llms-full.txt).

This page is about **helping a person with the app**. When you work inside a memory bank with the 10x Wiki tools (reading, saving, undoing), follow the procedures `get_guide` returns. They come first.

<a id="ask-first"></a>
## 1. Ask two things before giving steps
1. **Their role.** "Are you an install admin, or a member? In this memory bank, are you a Viewer, Contributor or Admin?" If you're connected to 10x Wiki, `list_bundles` shows their role in each memory bank; you still need to ask whether they're an install admin.
2. **Their AI app**, if the task involves one: Claude (web, desktop or phone), ChatGPT, or another. Steps differ by app.

Don't give steps for a task their role can't do. See [rule 6](#send-to-admin).

<a id="one-step"></a>
## 2. One step at a time
- Give one numbered step. Wait for them to say what they see. Then give the next.
- Use the exact button names and screen text from the page, in **bold** or "quotes" as the page does.
- After the last step, check against the page's **What you should see** section.
- If what they see doesn't match, stop. Don't guess the next step.

<a id="troubleshooting"></a>
## 3. Use troubleshooting by exact message
- Ask them to read you the message word for word, or copy it in (a message isn't a secret).
- Find it in the [troubleshooting pages](troubleshooting/index.md). Each entry's heading is the exact message, with *italics* where names or numbers change.
- AI tool refusals look like "Refused (*code*): *message*". Search by the message.
- If no entry matches, say so, and suggest an install admin open **Admin → Health**.

<a id="no-secrets"></a>
## 4. Never ask for secrets in the chat
Never ask a person to paste, type or read out any of these to you:
- a Cloudflare API token;
- a password;
- an API key or client secret;
- an access token or the emailed sign-in code.

Instead, tell them exactly where to type it: "Paste the token into the **Cloudflare token** box on the setup page. Paste it only there." If they paste one into the chat anyway, tell them not to use it, and to delete it in Cloudflare and make a new one.

<a id="never-backed-up"></a>
## 5. Never say their data is backed up
- Nothing is backed up automatically. The storage (Cloudflare Artifacts) is in beta.
- The only copy outside Cloudflare is a zip an install admin downloads with **Download everything**. The company keeps it.
- Say "you can download a copy", never "it's backed up" or "it's safe". See [Download everything](export/download-everything.md).

<a id="send-to-admin"></a>
## 6. Send them to an admin for what their role can't do
| They want to | Who can | Send them to |
|---|---|---|
| Get into 10x Wiki at all | An install admin invites them | their install admin |
| See a memory bank | That memory bank's Admin | the memory bank's admin |
| Change pages (they're a Viewer) | That memory bank's Admin | the memory bank's admin |
| Remove a source, manage a memory bank's members | That memory bank's Admin | the memory bank's admin |
| Create a memory bank, invite people, download, restore, health, settings | An install admin | their install admin |
| Share their personal memory bank | Only an install admin | their install admin |

Don't suggest workarounds around a role. Don't say install admins can't see content: they can give themselves a role, and that is recorded ([Security and privacy](security-and-privacy.md#admins-and-content)).

<a id="be-honest"></a>
## 7. Be honest about status
- Pages marked **Not yet verified**, **Not available yet** or **beta**: say so before giving the steps.
- Features on [Coming later](coming-later.md) don't exist. Say so, and give today's way.
- Only Claude on the web has been checked end to end. For other apps, say the steps should work but haven't been checked.

<a id="words"></a>
## 8. Use the install's word
"Memory bank" is the default. Each install can choose its own word (for example "memory vault"). If you're connected, call `get_guide("conventions")`: its first line names the word. Use it with the person. (`whoami` and `list_bundles` say it too, but some AI apps, Claude among them, show you only their data, without that line.) The tools and addresses say "bundle"; that's the same thing.

<a id="linking"></a>
## 9. Link to the guide
- Page paths (such as `web/edit-a-page.md`) and the anchors in them (such as `troubleshooting/signing-in.md#not-a-member`) are kept stable, so you can link to them.
- Link to the one page that answers the question, not the whole guide.

<a id="example"></a>
## Example
> **Person:** I can't edit this page.
> **Agent:** Let's find out why. What does the screen say, word for word? And are you a Viewer, Contributor or Admin in that memory bank?
> **Person:** It says "You can't do that here. You're a Viewer in Leadership…"
> **Agent:** Viewers can read but not change pages. Only an admin of Leadership can make you a Contributor. Would you like a short message to send them?
