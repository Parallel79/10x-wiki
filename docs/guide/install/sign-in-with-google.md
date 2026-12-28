# Let people sign in with Google

**Who this is for:** an install admin whose company uses Google Workspace. This is optional: the emailed code works for everyone without it.
**Role needed:** owner or admin of the Cloudflare account that runs this 10x Wiki, and someone who can create a project in your company's Google Cloud organization.

People at your company press **Google** instead of waiting for a code. The emailed code stays on beside it, for guests and in case Google ever stops working.

> **It needs a 10x Wiki newer than 0.6.2.** On 0.6.2 and older, Health calls Google a fault and **Repair sign-in** takes it off. The version is in the footer of every page. See [Update 10x Wiki](update-10x-wiki.md).

## Before you start
- Sign-in to the Cloudflare account that runs this 10x Wiki.
- A Google account at your company that can create a Google Cloud project. If you can't, ask whoever runs your Google Workspace.
- Know that your Cloudflare account keeps the Google secret. **Paste it only into Cloudflare**, never into 10x Wiki or an AI chat. 10x Wiki never asks for it.

Google and Cloudflare move their menus from time to time. If a name below isn't where it says, search their dashboard for it.

## Steps: find your team name
1. Open the Cloudflare dashboard and go to **Zero Trust** → **Settings** → **Team name and domain**.
2. Copy the **Team name**. Put it in place of `<team>` in these two addresses, and keep them for the next part:
   - `https://<team>.cloudflareaccess.com`
   - `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`

## Steps: make a Google client
1. Open the [Google Cloud console](https://console.cloud.google.com/) with your company account and create a project in your company's organization. Call it, for example, "10x Wiki sign-in".
2. Go to **APIs & Services** → **Credentials** → **Configure Consent Screen**, then **Get started**. Enter an app name and a support email.
3. For the audience, choose **Internal**. This lets in only accounts in your company's Google organization.

   > **Don't choose External**, even though Cloudflare's own instructions do. With External, any Google account reaches 10x Wiki's member check. Someone who left could still have a personal Google account under their old work address, and would get in until you remove them.
4. Enter a contact email, agree to Google's policy, and press **Create**.
5. Choose **Create OAuth client**. For **Application type**, choose **Web application**.
6. Under **Authorized JavaScript origins**, add the first address: `https://<team>.cloudflareaccess.com`.
7. Under **Authorized redirect URIs**, add the second: `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`. It must match exactly, with no space or slash at the end.
8. Press **Create**. Keep the client ID and client secret open for the next part.

## Steps: add Google in Cloudflare
1. In the Cloudflare dashboard, go to **Zero Trust** → **Integrations** → **Identity providers**.
2. Choose **Add new identity provider**, then **Google**. Not **Google Workspace**: that one asks for more than 10x Wiki needs, and Health calls it a fault.
3. Paste the client ID into **App ID** and the client secret into **Client secret**. Press **Save**.
4. Press **Test** next to Google and sign in with your company account. Cloudflare says the connection works. Don't go on until it does.

## Steps: turn it on for 10x Wiki
1. Go to **Zero Trust** → **Access controls** → **Applications** and open the app called **10x Wiki (*your address*)** to edit it.
2. Under **Login methods**, tick **Google**. **Keep One-time PIN ticked.** Tick nothing else, and leave **Accept all available identity providers** off.
3. If **Apply instant authentication** is on, turn it off. It works only with a single login method.
4. Save the app.

## What you should see
- In a private browser window, open your 10x Wiki and press **Continue**. Cloudflare's page has a **Google** button and the email box together.
- Signing in with Google lands on **Your memory banks**, as the same member with the same roles as before.
- The deeper check in **Admin → Health** says, under Login methods, "The emailed code (One-time PIN) and Google are offered." See [Check health](check-health.md).

Nobody is signed out, and AI apps stay connected.

## Good to know
- **Google proves the email; the member list still decides who gets in.** A colleague you haven't invited is refused, as before.
- **Invite people with their main Google address.** 10x Wiki sees the main address of the Google account, so an alias such as `sales@` or a second spelling doesn't match.
- **To end someone's access, remove them in 10x Wiki.** Closing their Google account doesn't sign them out or disconnect their AI apps. See [Remove someone](../members/remove-someone-from-10x-wiki.md).
- **Guests without a company Google account** type their email and use the code.
- **Other apps in the same Cloudflare account** that accept every login method now offer Google too.
- **On a shared computer,** Google can stay signed in after you sign out of 10x Wiki. Sign out of Google as well, or use a private window.
- **Repair sign-in keeps Google on.** If the old sign-in app was deleted, or accepted every login method, Google isn't carried over: the result says so, and you do "Turn it on for 10x Wiki" again.

## Steps: turn it off
1. Open the 10x Wiki app in Cloudflare, as in "Turn it on for 10x Wiki". Untick **Google**, keep **One-time PIN**, and save.
2. To send people straight to the code again, turn on **Apply instant authentication**.
3. If no other app uses Google, delete it under **Identity providers**, and delete the client in Google Cloud.

People then sign in with the code, with the same email and the same roles.

## If it didn't work
- **"Error 400: redirect_uri_mismatch", from Google.** The redirect address in the Google client isn't exactly `https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`. Correct it, wait a few minutes and try again.
- **"org_internal", or Google refuses the account.** It isn't an account in your company's Google organization. That is the Internal audience working. Use the company account, or the emailed code.
- **You can't choose Internal.** The Google project isn't in your company's Google Cloud organization. Create it there, or ask whoever runs your Google Workspace.
- **"*email* isn't a member of this 10x Wiki".** Look at the email it names. If it's a different address from the one that was invited, [invite](../members/invite-someone.md) the one it names.
- **There is no Google button.** Google isn't ticked on the 10x Wiki app, or **Apply instant authentication** is still on.
- **You go straight in with Google and never see the emailed code.** Cloudflare remembers your last sign-in for up to 24 hours, unless you sign out. The code is still on: [see both again](../troubleshooting/signing-in.md#not-asked).
- **Google went away after a repair.** On 0.6.2 or older, every repair takes it off: [update](update-10x-wiki.md) first. On a newer version, the old sign-in app had been deleted, or accepted every login method. Then turn Google on again, as in "Turn it on for 10x Wiki".
- **Google sign-in fails for everyone.** Use the emailed code meanwhile. The client secret in Cloudflare may be wrong or deleted in Google: make a new one and paste it into Cloudflare.

## Next
- [Check health](check-health.md)
- Optional: [Brand Cloudflare's sign-in page](brand-the-sign-in-page.md), the page with the Google button.
