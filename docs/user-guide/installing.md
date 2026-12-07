# Installing 10x Wiki, keeping it healthy, and updating it

> The full user guide is now in [docs/guide](../guide/index.md). This page is kept for reference.

For the person who installs 10x Wiki for their company. You don't need to know anything about Cloudflare or programming. It takes about fifteen minutes, most of it in Cloudflare's own screens. The decisions behind it are D62–D70 in `docs/DECISIONS.md`.

Your 10x Wiki runs in **your own Cloudflare account**: your notes stay there, not with Parallel79.

## What you need
- An email address you can open now (Cloudflare sends you codes).
- A payment card. Workers Paid costs $5 a month for the whole Cloudflare account. Zero Trust's Free plan asks for a card too, but doesn't charge it.

## 1. Open the installer
Parallel79 gives you the installer's address. It shows every step on one page.

![The installer's page: five numbered steps, ending with the token, your email and a name](images/installing/01-installer-desktop.png)

<img src="images/installing/01-installer-phone.png" alt="The same page on a phone" width="260">

## 2. A Cloudflare account
If you don't have one, choose **sign up at Cloudflare** on the installer page, then confirm your email address from the message Cloudflare sends.

## 3. The Workers Paid plan
Choose **Open Workers plans in Cloudflare**. If it already says **Workers Paid**, go on. If not, choose Workers Paid and pay. Without it, 10x Wiki stops working each day once a free limit is reached.

## 4. Turn on Cloudflare Zero Trust (free)
Sign-in uses it to email people a code.
1. Choose **Open Zero Trust in Cloudflare**.
2. Cloudflare asks for a **team name**. Anything works, such as your company's name. People see it in the sign-in address.
3. Choose the **Free** plan. Cloudflare asks for a card; the Free plan isn't charged.
4. Finish Cloudflare's questions and come back to the installer.

If you skip this, the installer stops before changing anything, marks this step and tells you.

## 5. Make a token
A token is a one-time key that lets the installer set things up in your account.
1. On the installer page, choose **Make the token in Cloudflare**. Cloudflare opens its "Create token" form with the permissions already ticked and the name **10x Wiki install (delete after use)**. Don't change them.
2. Under **Token expiration**, choose **7 days**.
3. Press **Review token**, then **Create token**.
4. Press **Copy** next to the token. Cloudflare shows it only once.

## 6. Install
Back on the installer page:
1. Paste the token.
2. Type your email address. You'll sign in with it, and you'll be the first admin.
3. Leave the name as `10x-wiki` unless you want another. Your 10x Wiki's address will be `https://10x-wiki.<your-account>.workers.dev`.
4. Press **Install 10x Wiki** and keep the page open for about a minute.

The installer then:
- checks the account;
- uploads 10x Wiki;
- gives it its address;
- sets up sign-in, so people get a code by email;
- makes you the first admin.

It lists each step as it finishes, with how long it took. The token is never stored.

If the token can see more than one Cloudflare account, the installer asks which one, and you paste the token again.

## 7. Delete the token, then sign in
1. Choose **Open API tokens in Cloudflare**, find **10x Wiki install**, and choose **Delete**.
2. Choose **Open your 10x Wiki**, then sign in with your email. Cloudflare emails you a code.

A brand-new address can take a minute or two to start working. If the page doesn't open, wait and try again.

## If 10x Wiki was installed another way
If someone deployed it for you, its own **setup page** (`/setup`) does steps 3 to 7 for sign-in only. The sign-in page links to it.

![The setup page on a new install: Workers Paid, Zero Trust, the token, then paste it here](images/installing/02-setup-desktop.png)

<img src="images/installing/02-setup-phone.png" alt="The setup page on a phone" width="260">

Only a token from the Cloudflare account that runs this 10x Wiki works there. Once sign-in is set up, the page offers only **Repair sign-in**, which makes the sign-in app again and keeps every member and role.

## Is everything working? Admin → Health
Install admins can open **Admin → Health** at any time. Each part of 10x Wiki gets a line: **Working**, **Needs attention**, **Broken** or **Not checked**. Each one says what was found and what to do about it.

![Admin → Health: eight checks, two needing attention, each with what to do](images/installing/03-health-desktop.png)

| Check | What a problem means | What to do |
|---|---|---|
| Sign-in settings | Sign-in isn't set up, or its settings don't fit together. | **Set up sign-in** or **Repair sign-in** (the link on the line). |
| Sign-in provider | Cloudflare Access doesn't know this 10x Wiki's sign-in app: it was probably deleted in Zero Trust. | **Repair sign-in**. |
| Sign-in session storage, Save ordering | A part of Cloudflare didn't answer. | Check cloudflarestatus.com, then try again later. |
| Member list | It didn't answer, or nobody is an install admin. | Try again later; ask Parallel79 if there's no admin. |
| Storage test save | Saving pages will fail. | Try again later, and download everything as soon as it works. |
| Last download | Nobody has downloaded a copy for a week, or ever. | **Download everything** (see the download and restore guide). |
| Version | A newer version is out. | **Update** (below). |

**Check the sign-in settings in Cloudflare**, at the bottom of the page, looks deeper: it compares the sign-in app in Cloudflare with how 10x Wiki needs it, and says which setting is off. It needs a read-only token from the link there, used once. Delete it afterwards.

## Updating
When a newer version is out, install admins see it at the top of the home page and the admin pages.

![The notice: Version 0.2.0 of 10x Wiki is out, with Update to 0.2.0](images/installing/04-update-notice-desktop.png)

1. Choose **Update to …**. The installer opens with your address filled in.
2. Make a token from the link there, the same way as step 5.
3. Paste it and press **Update**.
4. Delete the token.

Only 10x Wiki's own code changes: bundles, members, settings and sign-in stay, and nobody is signed out.

![The installer's update page: your address, the token, Update](images/installing/05-installer-update-desktop.png)

## Things that can stop you, and what they look like
- **"Zero Trust isn't turned on in this Cloudflare account yet."** Do step 4, then paste the token again.
- **"This Cloudflare account seems to be on the Workers Free plan."** Do step 3. If you're sure you already have Workers Paid, tick **I have Workers Paid: carry on anyway**.
- **"Cloudflare didn't accept the token."** It was copied only in part, deleted or expired. Make a new one.
- **"The token can't do this…"** It's from another Cloudflare account, or a permission was unticked. Make it again from the link without changing anything.
- **"This account already has a Worker called 10x-wiki."** Choose another name, or use **Update** if it's your 10x Wiki.
