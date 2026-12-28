# Troubleshooting: setup, install, update and health

## Setup, repair, the installer and updates

<a id="zero-trust"></a>
### "Zero Trust isn't turned on in this Cloudflare account yet. Turn it on (step *n*), then paste the token again."
Also: "This Cloudflare account hasn't turned on Zero Trust yet. …"
- **Fix:** open Zero Trust in Cloudflare, choose a team name, choose the **Free** plan, then paste the token again. Nothing was changed before this message.

<a id="workers-free"></a>
### "This Cloudflare account seems to be on the Workers Free plan. Upgrade to Workers Paid (step *n*), then paste the token again. If you already have it, tick the box below."
- **Fix:** upgrade to Workers Paid in Cloudflare. If you're sure you already have it, tick **I have Workers Paid: carry on anyway** and press the button again.
- **Not yet verified:** the plan check is a best guess (D64), so it may be wrong.

<a id="token-format"></a>
### "That doesn't look like a Cloudflare API token. Copy the whole token from Cloudflare and paste it again."
- **Fix:** press **Copy** next to the token in Cloudflare, and paste again. If you closed that page, make a new token: Cloudflare shows each token only once.

<a id="token-rejected"></a>
### "Cloudflare didn't accept the token. It may have been copied only in part, deleted or expired. Make a new one from the link on this page."
- **Fix:** make a new token from the link.

<a id="token-permission"></a>
### "The token can't do this: it's from another Cloudflare account, or a permission is missing. …"
### "That token can't see this 10x Wiki in Cloudflare. …"
### "That token can't see any Cloudflare account. Make it again from the link on this page."
- **Fix:** make the token again from the link on the page, **without changing the ticked permissions**, in the Cloudflare account that runs this 10x Wiki.

### "That token can see more than one Cloudflare account. Choose the one for 10x Wiki, then paste the token again."
- **Fix:** choose the account in the list, then paste the token again.

### "Sign-in is already set up. To set it up again, choose Repair sign-in."
- **Fix:** use [Repair sign-in](../install/repair-sign-in.md).

### "Type the email address you'll sign in with."
- **Fix:** fill in **Your email address**.

### "Paste the Cloudflare token first."
- **Fix:** paste the token, then press the button.

### "Cloudflare is busy or having trouble. Try again in a minute." / "Cloudflare didn't answer. Try again in a minute."
- **Fix:** try again in a minute. Check [cloudflarestatus.com](https://www.cloudflarestatus.com).

### "Something went wrong while talking to Cloudflare. …"
- **Fix:** paste the token and try again. On the installer, "anything already done is picked up where it stopped."

### "Cloudflare made the sign-in app but didn't give its client secret. Run setup again."
- **Fix:** run setup (or Repair sign-in) again.

### "Cloudflare couldn't give this account a workers.dev address. Open Workers & Pages in Cloudflare once (it makes one), then try again."
- **Fix:** open **Workers & Pages** in the Cloudflare dashboard once, then try again.

### "The name can have lowercase letters, numbers and dashes, and can't start or end with a dash."
### "This account already has a Worker called *name*."
- **Fix:** choose another name, or use Update if it's your 10x Wiki.

### "Type your 10x Wiki's address, the one that ends in workers.dev." / "That address isn't a 10x Wiki, so nothing was changed."
- **Where:** updating.
- **Fix:** type the address exactly, such as `https://10x-wiki.your-account.workers.dev`.

### "Set up 10x Wiki from its workers.dev address (…workers.dev), then add any other address later."
- **Fix:** open the setup page on the `workers.dev` address.

### "This form can't be sent"
- **Where:** the installer, setup or update page. "It came from another site, or the page was open too long. Nothing was changed. Open the page again and retry."
- **Fix:** open the page again and retry.

<a id="health-checks"></a>
## Health checks (Admin → Health)

| Check | Message | Fix |
|---|---|---|
| Sign-in settings | "Sign-in isn't set up: the Worker is missing …" | **Set up sign-in** ([Set up sign-in](../install/set-up-sign-in.md)). |
| Sign-in settings | "The sign-in address (ACCESS_ISSUER) isn't a Cloudflare Access address, so sign-in can't work." | **Repair sign-in**. |
| Sign-in settings | "The sign-in settings don't belong together: the client ID isn't the one in the sign-in address." | **Repair sign-in**. |
| Sign-in provider | "Cloudflare Access doesn't know this 10x Wiki's sign-in app any more. It may have been deleted in Zero Trust. Nobody can sign in." | **Repair sign-in**. Members keep their roles. |
| Sign-in provider | "Cloudflare Access didn't answer, so nobody can sign in right now." / "…is having trouble answering, so sign-in may fail." | Wait, check cloudflarestatus.com, **Check again**. |
| Sign-in provider | "…answered with settings for a different sign-in app." / "The sign-in app doesn't offer PKCE, which sign-in needs." | **Repair sign-in**. |
| Sign-in provider | "Not checked: the sign-in settings above need fixing first." | Fix Sign-in settings first. |
| Sign-in session storage (KV) | "KV took the test value but didn't give it back straight away. …" | **Check again** in a minute. |
| Sign-in session storage (KV) | "The KV storage for sign-in sessions didn't answer. People can't sign in, and AI apps can't connect." | Check cloudflarestatus.com, then check again later. |
| Save ordering (Durable Objects) | "The Durable Objects that keep saves in order didn't answer. Saving pages will fail." | Same. |
| Member list | "The member list (a Durable Object) didn't answer." | Same. |
| Member list | "The member list has no install admin." | "Ask Parallel79 for help: nobody can manage this 10x Wiki." |
| Storage test save | "Storage couldn't make a test save … Saving pages will fail too." | Try again later, and download everything as soon as it works again. |
| Last download | "Nobody has downloaded a copy of everything yet. …" / "The last download was *when*, by *who*." | [Download everything](../export/download-everything.md). "Once a week is a good habit." |
| Version | "Version *n* is out." | [Update](../install/update-10x-wiki.md). |
| Version | "It wasn't deployed by the installer, so it can't look up newer versions." | Not a fault. Update it the way it was deployed. |
| Version | "The newest version couldn't be looked up just now." | "Try again later. Nothing is wrong with this 10x Wiki." |
| Version | "Cloudflare builds it from your copy of the 10x Wiki repository on GitHub." | Not a fault. Update with Sync fork on GitHub: [Update](../install/update-10x-wiki.md). |
| Any | "This check got no answer within 8 seconds." / "This check couldn't run." | **Check again**. If it lasts, check cloudflarestatus.com. |

### The deeper sign-in check
| Line | Message when it's wrong | Fix |
|---|---|---|
| Token | "That token can't see this 10x Wiki in Cloudflare. It may be from another account, or a permission is missing." | Make the token again from the link, in the right account. |
| Sign-in app in Cloudflare | "Cloudflare has no sign-in app with this 10x Wiki's client ID. It may have been deleted." | [Repair sign-in](../install/repair-sign-in.md). |
| Return address after sign-in | "The return address isn't *…*/callback, so sign-in fails at the last step. …" | Repair sign-in. |
| What sign-in asks for | "It asks for *…*; it should ask for openid and email only." | Repair sign-in. |
| PKCE | "PKCE is off. Sign-in needs it." | Repair sign-in. |
| Client secret required | ""Allow PKCE without client secret" is on, so anyone could act as this 10x Wiki at sign-in." | Repair sign-in **now**. |
| Login methods | "Every login method on the account is offered, not only the emailed code." | Repair sign-in. It leaves the emailed code only: if people use Google, [turn it on again](../install/sign-in-with-google.md) afterwards. |
| Login methods | "A login method other than the emailed code and Google is offered: *name*." | Repair sign-in. It keeps Google and takes the others off. |
| Login methods | "The emailed code (One-time PIN) isn't offered, so guests can't sign in, and a broken Google setup would lock everyone out." | Repair sign-in: it puts the code back and keeps Google. |
| Login methods | "Cloudflare's "Google Workspace" login method asks for more than 10x Wiki needs: use "Google" instead." | [Let people sign in with Google](../install/sign-in-with-google.md), then Repair sign-in. |
| Straight to the email code | "People see a "choose a login method" screen first." | Optional. Repair sign-in turns it on. Checked only when the emailed code is the only login method. |
| Workers plan | "The account seems to be on the Workers Free plan. …" | Upgrade to Workers Paid. If you have it already, nothing needs doing. |
| Workers plan | "Couldn't tell which Workers plan the account has: the token can't read billing." | Not a fault. |

The fix for each sign-in line reads: "Choose Repair sign-in on the setup page: it makes the sign-in app again, exactly as it should be."
