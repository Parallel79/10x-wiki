# Install from GitHub

**Who this is for:** the person who installs 10x Wiki for their company, without the installer. You become its first install admin.
**Role needed:** owner or admin of the company's Cloudflare account, and a GitHub account.

You make your own copy of the 10x Wiki repository on GitHub (a fork), and Cloudflare builds and runs it. Updates come from GitHub's **Sync fork** button, and Cloudflare rebuilds by itself.

> **Not yet verified:** no install this way has been timed from start to finish yet. The goal is under 20 minutes.

## Before you start
- A Cloudflare account on the **Workers Paid** plan. See [What it costs](../start-here/what-it-costs.md).
- A GitHub account.
- An email address you can open now. You'll sign in with it.
- Your names chosen: the install, the connector, the memory banks. See [Naming your wiki](../start-here/naming-your-wiki.md).
- **Moving an install you already have?** Don't delete its Worker to make a new one. Deleting a Worker deletes its member list, roles, connected apps and audit log; only the memory banks survive. Connect the existing Worker instead: in Cloudflare, open it, then **Settings** → **Build** → **Connect**, and choose your fork.

## Steps
**On GitHub**
1. Open `github.com/Parallel79/10x-wiki` and press **Fork**.
2. Keep **Copy the `stable` branch only** ticked, and press **Create fork**. `stable` only ever holds released versions.

**In Cloudflare**

3. Go to **Workers & Pages** → **Create** → **Import a repository**.
4. The first time, Cloudflare asks to connect to GitHub. Allow it, for your fork only if you like.
5. Choose your fork.
6. On "Set up your application":
   - **Project name:** `10x-wiki`, or another name. Use lower-case letters, digits and dashes. It becomes the first part of your address: `name.your-account.workers.dev`. Treat it as permanent: see [Naming your wiki](../start-here/naming-your-wiki.md).
   - **Build command:** keep `npm run build`. It gives this install its own storage, named after the Worker.
   - **Deploy command:** keep `npx wrangler deploy`.
   - **Enable Preview builds:** turn it **off**. 10x Wiki doesn't support preview builds yet.
   - **Protect with Cloudflare Access:** leave it **off**. 10x Wiki sets up its own sign-in in step 8. This switch would also block your AI apps.
7. Press **Deploy**, and wait for the build to finish. It takes a minute or two.
8. Open your new address. You see **Sign-in is not set up yet**. Follow [Set up sign-in](set-up-sign-in.md).

## What you should see
- The build log in Cloudflare ends with **Success** and lists `env.ARTIFACTS (name)`, where *name* is your Worker's name.
- With a name other than `10x-wiki`, the log says: Worker name: "*name*" (from Cloudflare's build). The memory banks' storage is "*name*" too.
- After [Set up sign-in](set-up-sign-in.md), you see "Your memory banks" and **Admin** in the account menu.
- **Admin → Health → Version** says Cloudflare builds it from your copy of the repository on GitHub. See [Update 10x Wiki](update-10x-wiki.md).

## If it didn't work
- **"This Worker is deployed as "*name*", but its storage (the Artifacts namespace) is "10x-wiki"."** The build command was cleared. In the Worker's **Settings** → **Build**, set **Build command** to `npm run build`, then **Retry build**. The deploy stops on purpose: without it, this install would share another install's memory banks.
- **"a namespace with this account ID and title already exists"** A Worker with the same name was deleted, and its sign-in storage (`name-oauth-kv`) was left behind. Delete that store under **Storage & databases** → **Workers KV**, then **Retry build**. You lose only the old install's sign-ins and AI connections. Its memory banks are elsewhere and survive.
- **"Your Wrangler configuration needs a `previews` block"** Preview builds are on. Turn them off under **Settings** → **Build**. Your live install isn't affected: this was a build of another branch.
- **"The Cloudflare application detection logic has been run in the root of a workspace"** Your fork is older than 0.2.2. On GitHub, press **Sync fork**, then **Retry build**.
- **Cloudflare says the name is already taken.** Choose another name. Or, if it's your own install, connect that Worker as in "Before you start", rather than deleting it.
- More: [Setup, install and health messages](../troubleshooting/setup-install-and-health.md).

## Next
- [Set up sign-in](set-up-sign-in.md), if you haven't yet
- [Invite your first members](invite-your-first-members.md)
- [Update 10x Wiki](update-10x-wiki.md): Sync fork, when a new version is out
