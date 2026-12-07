# Troubleshooting: signing in

Each entry is headed with the exact message. Find yours with your browser's search (Ctrl+F, Cmd+F on a Mac).

<a id="not-a-member"></a>
### "*email* isn't a member of this 10x Wiki"
Also, from an AI app: "*email* is not a member of this 10x Wiki."
- **Where:** after you enter the code. The page says "Ask an admin to invite you. If you use a different email for work, sign in with that one."
- **Why:** the email you typed isn't on the member list. Either you used another email, or nobody invited you, or you were removed.
- **Fix:**
  1. Press **Sign in with another email** and use the email you were invited with.
  2. If that doesn't work, ask an install admin to [invite you](../members/invite-someone.md). Members can't invite each other.

<a id="not-set-up"></a>
### "Sign-in is not set up yet"
Also, from an AI app: "Sign-in is not set up for this install."
- **Where:** on the sign-in page of a new install.
- **Why:** the install was deployed, but its emailed-code sign-in hasn't been set up in Cloudflare.
- **Fix:** whoever installed it presses **Set up sign-in** and follows [Set up sign-in](../install/set-up-sign-in.md). Members can't fix this.
- Right after setup, it can take up to a minute to start working. Wait, then try again.

<a id="sign-in-didnt-work"></a>
### "Sign-in didn't work"
Followed by one of:
- **"Sign-in was cancelled, or the code didn't arrive."** You cancelled on Cloudflare's page, or the code expired. Press **Try again**. Check your spam folder for the code.
- **"This sign-in link no longer works. Start again."** A sign-in attempt lasts 10 minutes, in the same browser. Press **Try again** and finish within 10 minutes, without switching browsers.
- **Another message from Cloudflare.** Press **Try again**. If it keeps happening, an install admin should open [Check health](../install/check-health.md).

<a id="signed-out"></a>
### "You're signed out"
- **Where:** after Sign out, or when your 30-day sign-in ends.
- **Fix:** press **Sign in**.

### No code arrives
- Check your spam or junk folder. The email comes from Cloudflare.
- Check you typed the email you were invited with.
- Wait a minute, then press **Try again** for a new code.

### Someone else is signed in on a shared computer
- **Why:** Sign out ends the 10x Wiki session, but Cloudflare remembers the emailed-code sign-in for up to 24 hours in that browser (a known gap, D45).
- **Fix:** close the browser completely, or use a private window. See [Sign in and out](../web/sign-in-and-out.md).

<a id="form-expired"></a>
### "This form can't be sent"
- **Where:** after pressing a button in the web app. The page says "It came from another site, or it was opened before you last signed in. Nothing was changed. Go back, reload the page and try again."
- **Why:** the page was opened before your last sign-in, or the form was sent from another site.
- **Fix:** go back, reload the page, and try again.
