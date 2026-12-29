> **Archived 28 December 2026.** A record; paths and branches in it may be old. Only manual check 4.2 still uses its steps. For a timed install, see section 13 of `docs/testing/manual-checks.md`.

# Testing the install yourself (S8)

This is a step-by-step test you run yourself. Each part answers one or more of the open decisions in `docs/DECISIONS.md`: D61, D62, D64, D67, D69, D70, and the A6 timing in PLAN.

**Time:** about 75 minutes, or 90 if you use a brand-new Cloudflare account.

**What it touches:** a throwaway install called `10x-wiki-trial` and the installer Worker. Your live install (`10x-wiki`) and its Access app are never changed. Part G removes everything the test made.

## What each part tells you

| Part | What you do | Decision it answers |
|---|---|---|
| A | Put the installer up | D62: is an installer page acceptable, and where should it live? |
| B | A timed install, as a customer would do it | A6 (under 20 minutes?), D64 (is Workers Paid detected?), D70 (do the Zero Trust screens need pictures?) |
| C | Sign in, then Admin → Health | D69 (does the doctor work live, signed in?) |
| D | Break it on purpose | D69, and the "each doctor failure is tested" gate |
| E | Download, then restore | D61 (restore on a deployed install) |
| F | Update | D67: is "make a token, paste, press Update" good enough, or do you want option (b) or (c)? |
| G | Clean up | — |

Write your results in the sheet at the end as you go.

## Before you start

You need:
- a terminal in this repo, on branch `build/s7-s8`;
- `npm install` already run;
- `npx wrangler login` done, signed in to your Cloudflare account.

**Choose an account for Part B.**
- **A brand-new Cloudflare account (best).** Use a second email address. It's the only way to see what a customer sees: Workers Paid, the Zero Trust sign-up, and the plan check working on an account without them. It costs $5 for one month of Workers Paid; cancel it in Part G. Take screenshots of Cloudflare's Zero Trust sign-up screens as you go; they answer D70.
- **Your own account (quicker).** It already has Workers Paid and Zero Trust, so steps 2–4 of the installer are just "already done". You can't test plan detection on Free or the Zero Trust sign-up this way.

The installer itself (Part A) always goes in **your** account, because that's where Parallel79 would run it.

---

## A. Put the installer up (5 min) → D62

```sh
cd apps/installer
npx wrangler deploy
```

The build step packs the current 10x Wiki release into the installer first, so this takes about a minute. Wrangler prints the address, which should be `https://10x-wiki-installer.<your subdomain>.workers.dev`.

**Check:**
1. Open it in your browser. You see one page with five numbered steps.
2. Open `<installer address>/version.json`. It shows `{"version":"0.1.0"}`.
3. Open it on your phone. The steps read top to bottom, nothing runs off the side.

**What it tells you for D62:** whether you're happy with a Parallel79-run installer page in place of the Deploy to Cloudflare button, and whether this address (or a custom domain) is where it should live. Every install it deploys remembers this address for updates, so moving it later means each install needs one update from the new address.

---

## B. The timed install (15–20 min) → A6, D64, D70

**Start a stopwatch when you open the installer page.** Note the time at the end of each step in the sheet.

Follow the installer page exactly as a customer would. The steps below say what to look for.

1. **Cloudflare account.** For a new account: sign up from the installer's link, then confirm your email.
2. **Workers Paid.** Choose the link. On a new account, upgrade. Note whether the screens matched what the installer said.
3. **Zero Trust.** Choose the link. On a new account: pick a team name, choose Free, enter the card. **Take screenshots of each Cloudflare screen.** Note anything that confused you.
4. **Token.** Choose **Make the token in Cloudflare**.
   - Check that the name is "10x Wiki install (delete after use)" and six permissions are ticked.
   - Set **Token expiration** to **7 days**.
   - Press **Review token**, then **Create token**, then **Copy**.
   - Keep the token in your password manager for this test only. You'll use it again in Parts D and F. A customer would make a new one each time.
5. **Install.**
   - Paste the token.
   - Type your email (or the new account's email).
   - **Change the name to `10x-wiki-trial`.** This matters in your own account: `10x-wiki` is already your live install.
   - Press **Install 10x Wiki**.

**Stop the stopwatch** when the "installed" page appears.

**Check on the installed page:**
- Each step is listed with its time in seconds.
- The token doesn't appear anywhere on the page, or in the address bar.
- It links to delete the token and to open your new 10x Wiki.

**D64 test (new account only).** If you can, run step 5 once **before** upgrading to Workers Paid.
- Expected: it stops with "This Cloudflare account seems to be on the Workers Free plan", before changing anything.
- Then upgrade and paste again.
- If it wrongly said Free **after** you upgraded, tick "I have Workers Paid: carry on anyway". Then tell me: plan detection needs changing.

**D70 test (new account only).** Run step 5 once **before** turning on Zero Trust.
- Expected: it stops with "Zero Trust isn't turned on in this Cloudflare account yet", and step 4 is marked.

**Watch for one unknown.** Nobody has tried Artifacts on a brand-new account yet. If the install fails at the upload step with a message about Artifacts, copy the message for me. That would be a new finding.

---

## C. Sign in and check Health (5 min) → D69

1. Open `https://10x-wiki-trial.<your-subdomain>.workers.dev`. A new address can take a minute or two to start working.
2. Sign in with your email and the emailed code.
   - **Check:** you see the home page, and the footer says "10x Wiki 0.1.0".
3. Go to **Admin → Health**. Expected:

| Check | Expected |
|---|---|
| Sign-in settings | Working |
| Sign-in provider | Working |
| Sign-in session storage | Working |
| Save ordering | Working |
| Member list | Working, with you as install admin |
| Storage test save | Working |
| Last download | Needs attention: no download yet (that's right) |
| Version | Working: 0.1.0 is the newest |

4. **The deeper check**, at the bottom of the page.
   - Paste your token (the install token works, being a superset of the read-only one) and press the button.
   - Expected: every line under it is Working, including **Workers plan**.
   - On a new account, Workers plan is the real D64 answer: does it say Paid?
5. **Check on a phone:** the Health page and the tabs fit the screen.

---

## D. Break it on purpose (15 min) → D69 and the doctor gate

Do these one at a time. After each, open **Admin → Health** and note what it says, then repair it.

**D1. Change a sign-in setting in Cloudflare.**
1. Go to Zero Trust → Access → Applications and open **10x Wiki (10x-wiki-trial.…workers.dev)**.
2. Make one change and save:
   - add the `profile` scope; or
   - turn on another login method (for example Google); or
   - tick "Allow PKCE without client secret".
3. Health's ordinary checks still say Working. That's expected: they can't see inside Cloudflare.
4. **Run the deeper check with the token.** Expected: the line for that setting says what's wrong and what to do.
5. **Repair:** open `/setup?repair=1` on the trial, paste the token, then press the button.
   - The deeper check is all Working again.
   - You're still an admin.
   - Your members and roles are unchanged.

**D2. Delete the sign-in app.**
1. In Zero Trust, delete **10x Wiki (10x-wiki-trial.…workers.dev)**.
2. Reload Health. You stay signed in, because your session is 10x Wiki's own.
   - Expected: **Sign-in provider: Broken**, with **Repair sign-in**.
3. Repair as in D1. Sign out, then sign in again to prove it works.

**D3. Remove a secret.**
1. Run:

   ```sh
   npx wrangler secret delete ACCESS_CLIENT_SECRET --name 10x-wiki-trial
   ```

2. Sign out and open the trial.
   - Expected: "Sign-in is not set up yet", with **Set up sign-in**.
3. Choose it: `/setup` asks for the token and your email. Your existing admins stay as they were.
4. Sign in again. Health is Working.

**D4. Last download.** Covered in Part E.

**D5. Version.** Covered in Part F.

The checks for session storage, save ordering, member list and storage only fail when Cloudflare itself is down. I tested those failures in code, since they can't be caused on purpose.

---

## E. Download and restore (5 min) → D61

1. Make a page in any bundle on the trial.
2. Go to **Admin → Download**, then **Download everything**.
   - Health now says **Last download: Working**.
3. Choose **Restore a bundle from a zip** and pick the bundle's zip from the download.
   - Expected: it comes back as "*name* (restored *date*)", with every page.
   - The log has a restore line.
   - The original bundle is unchanged.

---

## F. Update (10 min) → D67

This is the one that answers D67. **Count your clicks and time it.**

1. **Make a newer version.** In the repo, change `apps/worker/src/version.ts` to `0.1.1`. Then put up the installer again:

   ```sh
   cd apps/installer && npx wrangler deploy
   ```

   `<installer address>/version.json` now shows 0.1.1. It can take up to 5 minutes, because the file is cached.

2. **Skip the six-hour wait.** The trial only asks for the newest version every six hours, so clear its saved answer:

   ```sh
   npx wrangler kv namespace list        # note the id of 10x-wiki-trial-oauth-kv
   npx wrangler kv key delete release:latest --namespace-id <that id> --remote
   ```

3. **The notice.** Reload the trial's home page.
   - Expected: "Version 0.1.1 of 10x Wiki is out" with **Update to 0.1.1**.
   - It shows on admin pages too, but not for a plain member (if you invite one).

4. **Start the stopwatch, then update.**
   - Choose **Update to 0.1.1**. The installer opens with the trial's address filled in.
   - Paste the token and press **Update**.
   - Stop the stopwatch when it says it's done. A customer would also make and delete a token here; add about 90 seconds for that.

5. **Check:**
   - You're still signed in, with no new sign-in needed.
   - The page from Part E is still there.
   - The footer says 0.1.1, and Health says Version: Working.

6. **Put the version back:**

   ```sh
   git checkout apps/worker/src/version.ts
   ```

**What it tells you for D67:** whether this is close enough to "one click" for your customers.
- **(a)** Keep it: about two minutes, and it needs a token each time.
- **(b)** Store a narrow update-only token in each install, so Health has a real **Update now** button. It's one click, but each install keeps a long-lived key.
- **(c)** GitHub fork plus Sync fork. The repo has to be public, and each customer keeps a fork.

---

## G. Clean up (5 min)

1. **Cloudflare dashboard → Workers & Pages:**
   - Delete `10x-wiki-trial`.
   - Delete `10x-wiki-installer`, unless you want to keep it as the real one (D62).
2. **Storage → KV:** delete `10x-wiki-trial-oauth-kv`.
3. **Zero Trust → Access → Applications:** delete **10x Wiki (10x-wiki-trial.…workers.dev)**.
   - Leave the One-time PIN login method and the "10x Wiki: anyone proves their email" policy. Your live install uses them too.
4. **Artifacts:** the trial's bundles live in the Artifacts namespace `10x-wiki-trial`. Ask me to empty it; I have a helper that wipes a namespace, used for the earlier test install.
5. **API tokens:** delete "10x Wiki install (delete after use)".
6. **New account only:** cancel Workers Paid, or delete the account.

---

## Results sheet

| | Result |
|---|---|
| Account used | new / my own |
| B1 account sign-up | min |
| B2 Workers Paid | min |
| B3 Zero Trust sign-up | min |
| B4 token | min |
| B5 installer run (shown per step on the page) | s |
| **Total, page opened → installed** | **min** (target under 20) |
| Sign-in worked first time | yes / no |
| Plan check correct on Free / on Paid (D64) | / |
| Zero Trust check stopped me before changing anything (D70) | yes / no |
| Zero Trust screens needed pictures? (D70) | yes / no |
| Health all as expected (C) | yes / no: which |
| D1 deeper check named the change | yes / no |
| D2 provider Broken, Repair fixed it | yes / no |
| D3 Set up sign-in fixed it, admins kept | yes / no |
| E restore complete | yes / no |
| F update: clicks / time / still signed in | / / |
| Anything confusing, in your words | |

## What to send me afterwards

- **D62:** keep the installer page? Where should it live?
- **D64:** was the plan detected right? Or a screenshot of Billing → Subscriptions on an account with Workers Paid.
- **D67:** option (a), (b) or (c).
- **D69 and D61:** approve them as checked, or tell me what failed.
- **D70:** your Zero Trust screenshots, if you want them in the guide. I'll scrub the team name and add them.
- **A6:** your total time, and anything a non-technical person would have stuck on.
