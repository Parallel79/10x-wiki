# Troubleshooting: signing in

Each entry is headed with the exact message. Find yours with your browser's search (Ctrl+F, Cmd+F on a Mac).

<a id="not-a-member"></a>
### "*email* isn't a member of this 10x Wiki"
Also, from an AI app: "*email* is not a member of this 10x Wiki."
- **Where:** after you enter the code, or choose a Google account. The page says "Ask an admin to invite you. If you use a different email for work, sign in with that one."
- **Why:** the email it names isn't on the member list. Either you used another email or Google account, or nobody invited you, or you were removed. With Google, 10x Wiki sees the account's main address, not an alias.
- **Fix:**
  1. Press **Sign in with another email** and use the email you were invited with. An AI app's page has no such button: follow [these steps](connecting-your-ai.md#not-a-member).
  2. If that doesn't work, ask an install admin to [invite you](../members/invite-someone.md). Members can't invite each other.

<a id="not-set-up"></a>
### "Sign-in is not set up yet"
Also, from an AI app: "Sign-in is not set up for this install."
- **Where:** on the sign-in page of a new install.
- **Why:** the install was deployed, but its sign-in hasn't been set up in Cloudflare.
- **Fix:** whoever installed it presses **Set up sign-in** and follows [Set up sign-in](../install/set-up-sign-in.md). Members can't fix this.
- Right after setup, it can take up to a minute to start working. Wait, then try again.

<a id="sign-in-didnt-work"></a>
### "Sign-in didn't work"
Followed by one of:
- **"Sign-in was cancelled or didn't finish."** You cancelled on Cloudflare's or Google's page, or the code expired. Press **Try again**. If you're waiting for a code, check your spam folder.
- **"This sign-in link no longer works. Start again."** A sign-in attempt lasts 10 minutes, in the same browser. Press **Try again** and finish within 10 minutes, without switching browsers.
- **Another message from Cloudflare.** Press **Try again**. If it keeps happening, an install admin should open [Check health](../install/check-health.md).

<a id="signed-out"></a>
### "You're signed out"
- **Where:** after Sign out.
- **Fix:** press **Sign in**.

### No code arrives
- Check your spam or junk folder. The email comes from Cloudflare.
- Check you typed the email you were invited with.
- Wait a minute, then press **Try again** for a new code.

### Google shows an error, or there is no Google button
- **"Error 400: redirect_uri_mismatch"** or **"org_internal"**: these come from Google. If you're a member, use the emailed code and tell an install admin. If you're the admin, see [Let people sign in with Google](../install/sign-in-with-google.md#if-it-didnt-work).
- **No Google button:** it isn't turned on, or isn't set up fully. Use the emailed code, and ask an install admin.

<a id="not-asked"></a>
### I wasn't asked how to sign in
You press **Continue** and you're signed in at once, with no choice between Google and the emailed code.
- **Why:** you hadn't signed out in that browser, and Cloudflare remembers your last sign-in there for up to 24 hours, however you signed in. Both ways to sign in are still on.
- **Fix:** nothing is wrong, so you can carry on. To choose again, or to use another email, press **Sign out** in the account menu, then sign in. If you aren't a member, there's no account menu: press **Sign in with another email** instead.
- **It still happens after Sign out:** your 10x Wiki may be on 0.6.2 or older, where Sign out didn't end Cloudflare's sign-in. An install admin can [update it](../install/update-10x-wiki.md). Until then, sign in from a new private window.

<a id="still-remembered"></a>
### "Cloudflare may still remember you in this browser."
- **Where:** after Sign out, or after **Sign in with another email**.
- **Why:** Cloudflare didn't confirm that it has signed you out. After Sign out, your 10x Wiki session has ended all the same, and the page says so.
- **Fix:** press **Try again**. If the message comes back and the computer is shared, close every browser window before someone else uses it. If it happens every time, tell an install admin.

### "Signing you out…" stays on the screen, or Cloudflare shows an error
- **Why:** after Sign out, your 10x Wiki session has already ended. Cloudflare didn't answer, or didn't send you back.
- **Fix:** press **Continue**, or open your 10x Wiki's address again. On a shared computer, close every browser window.

### Someone else is signed in on a shared computer
- **Why:** they closed the page without pressing **Sign out**. Or you chose Google, and their Google account is still signed in in that browser.
- **Fix:** press **Sign out** in the account menu, and sign out of Google if it's open there. Then sign in as yourself. See [Sign in and out](../web/sign-in-and-out.md).

<a id="form-expired"></a>
### "This form can't be sent"
- **Where:** after pressing a button in the web app. The page says "It came from another site, or it was opened before you last signed in. Nothing was changed. Go back, reload the page and try again."
- **Why:** the page was opened before your last sign-in, or the form was sent from another site.
- **Fix:** go back, reload the page, and try again.
