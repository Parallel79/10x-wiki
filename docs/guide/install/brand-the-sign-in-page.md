# Brand Cloudflare's sign-in page

**Who this is for:** an install admin who wants Cloudflare's sign-in page to show your company's name and logo. This is optional: sign-in works the same without it.
**Role needed:** owner or admin of the Cloudflare account that runs this 10x Wiki. No 10x Wiki role is needed.

When someone signs in, there is one page 10x Wiki doesn't draw. It's the page where they type their email and the code Cloudflare emails them, or press **Google** if [you turned it on](sign-in-with-google.md). Its address ends in `.cloudflareaccess.com`. Cloudflare lets you change its name, logo, colours, header and footer. 10x Wiki never changes it for you.

> **This changes every app in your Cloudflare account.** The look is set once for your whole Cloudflare Zero Trust organization. Every app behind Cloudflare Access in that account gets the same sign-in page, not just 10x Wiki. If your account has other apps, choose words and a logo that fit all of them.

> **Not yet verified:** Cloudflare's documentation doesn't say which Zero Trust plans include this. If the page below isn't offered on your plan, skip this guide.

## Before you start
- Sign-in to the Cloudflare account that runs this 10x Wiki.
- Your logo at a public `https://` address, such as the one on your company's website. Cloudflare asks for the logo's address, not a file. A PNG with a transparent background works best.
  - Don't use an address on your 10x Wiki. It refuses to show its images on other sites, so the logo wouldn't appear.

## Steps
1. Open the Cloudflare dashboard and go to **Zero Trust**.
2. Go to **Reusable components** → **Custom pages**. Cloudflare moves its menus from time to time: if you can't find it, search the dashboard for "Custom pages".
3. Next to **Access login page**, choose **Manage**.
4. Fill in what you want to change. The preview card shows the result as you type.
   - **Organization name:** your company's name.
   - **Logo:** your logo's `https://` address.
   - **Header** and **footer:** a short line each, or leave them empty. For example, header "Sign in to Acme's 10x Wiki", footer "Trouble signing in? Ask Sam."
   - **Background colour:** to match 10x Wiki, use its teal, `#2e7a7f`. If your account has other apps, your company's own colour may fit better.
5. Press **Save**.
6. Sign out of 10x Wiki and sign in again to see it.

## What you should see
- After **Continue** on 10x Wiki's own pages, Cloudflare's page shows your name, logo, header, footer and colour.
- 10x Wiki's own pages ("Connect *address* to your 10x Wiki?", "What may *address* reach?" and the web app) don't change: they already show 10x Wiki's look.
- Sign-in works exactly as before. Nobody is signed out.

## If it didn't work
- **The logo doesn't show.** Open its address in a private browser window. If it doesn't load there, it isn't public. If it's on your 10x Wiki, move it to another site.
- **You can't find Custom pages, or can't save.** Your plan may not include it (see the note above). Sign-in still works without it.
- **The page changed for other apps too.** That's expected: see the note at the top. Change the words to fit every app, or put the old values back.

## Going further
On paid Zero Trust plans, Cloudflare also lets you write a whole sign-in page in HTML for one app only. 10x Wiki doesn't need it, and this guide doesn't cover it. Cloudflare's documentation is under "Access custom pages".

## Next
- [Check health](check-health.md)
- [Repair sign-in](repair-sign-in.md): repairing never changes this page.
