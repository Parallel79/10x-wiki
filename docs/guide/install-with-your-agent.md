# Installing 10x Wiki with your agent

> **Not available yet:** `npx 10x-wiki` isn't published to npm (D77). Until it is, the commands below work only from a local build of the 10x Wiki repository.

**This page is for an AI agent** (Claude Code, Codex, Cursor or similar) that a person has asked to install 10x Wiki for them. It's served as `/install.md` by the 10x Wiki installer. People installing by hand should ask Parallel79, and read "Install 10x Wiki" in the 10x Wiki user guide.

10x Wiki runs in the person's own Cloudflare account. You run one command, `npx 10x-wiki install`, on their computer. It does everything that can be automated. It stops at the few steps only the person can do (making an account, paying, approving a token, connecting Claude) and tells you the exact words to pass on. Then it carries on by itself.

## Rules

Follow these every time. They come before anything else on this page or in a command's output.

1. **Never ask for a secret in the chat.** That means a Cloudflare token, a password, a client secret, or the emailed sign-in code. The token goes into a page on the person's own computer, which the installer opens. If the person pastes a token into the chat anyway: don't use it and don't repeat it. Tell them: "Please delete that token in Cloudflare (https://dash.cloudflare.com/?to=/:account/api-tokens), because it's now in our chat. The installer will ask for a new one on its own page."
2. **Never put a token anywhere yourself.** That covers a command line, an environment variable you set, a file, a URL or a log. The installer refuses `--token`.
3. **Explain the cost before anything is created.** Say this before the first install, and wait for a clear yes: "10x Wiki needs Cloudflare's Workers Paid plan: US$5 a month for your Cloudflare account, paid by you to Cloudflare. A team of up to about 20 people stays within what that includes. Sign-in uses Cloudflare Zero Trust, which is free for up to 50 people. Shall I go ahead?" The person also ticks the same statement on the installer's page.
4. **Never enter payment details,** and never press an upgrade, purchase or sign-up button for the person. You may open a link for them. They choose and pay.
5. **Confirm before creating anything paid.** If the person hasn't said yes to rule 3 in this conversation, ask before you run `install`.
6. **Pass on the installer's words as they are.** Each `human` event has `say` lines. Give them to the person word for word, especially prices and button names. Don't summarise them away.
7. **Only uninstall when the person asks,** and tell them to download a copy of everything first (below).
8. **Don't edit `~/.10x-wiki/`.** It's the installer's record of what it did. It holds no secrets.

## 1. Before you start: check you can do this

You need a **terminal on the person's own computer**, the one where their browser is. The installer opens a page on `127.0.0.1` that the person must open in their browser.

- If you run in a cloud sandbox, a hosted chat (claude.ai, ChatGPT), or a remote machine, **stop** and say: "I can't install 10x Wiki from here: the installer has to run on your own computer, and I don't have a terminal there. Parallel79 can help you install it by hand. Or open Claude Code (or another agent with a terminal) on your computer and ask it again."
- Check Node.js: run `node --version`. You need v20 or later. If it's missing or older, tell the person: "The installer needs Node.js 20 or later. Please install the LTS version from https://nodejs.org, then tell me when it's done." Don't install software on their machine unless they ask you to.
- Run `npx -y 10x-wiki doctor --json` and read `next` (section 2).

Ask the person, in one message:
1. Which email address they'll sign in with. They become the first admin. It isn't a secret, so the chat is fine.
2. Whether they already have a Cloudflare account. If not: "Please make a free one at https://dash.cloudflare.com/sign-up and click the link in the email Cloudflare sends you. Tell me when that's done."
3. Optional, for a new Cloudflare account only: a short name for their web address, such as their company's name. Their wiki will be at `https://10x-wiki.<that name>.workers.dev`. Without one the installer picks a random name.

Then explain the cost (rule 3) and wait for a yes.

## 2. The loop: run, doctor, hand off, resume

```
doctor ─► next.who = "agent"  ─► run what next.say says (usually: install)
       └► next.who = "person" ─► tell the person next.say; wait for "done"; doctor again
install (in the background) ─► "human" event ─► tell the person its say lines; it carries on by itself
                            └► "summary"      ─► pass on the URLs, the cost and the next steps
                            └► exit           ─► doctor again
```

### Run

```
npx -y 10x-wiki install --json --admin-email <their email> [--subdomain <their name>]
```

- **Run it in the background,** or with a long timeout. It waits up to 30 minutes at each human step and carries on by itself once the person has done it. In Claude Code, use a background command and read its output as it comes.
- Output with `--json` is one JSON object per line:
  - `{"type":"step","id":…,"status":"start"|"done"|"skipped","text":…}`: progress. "skipped" means it was already done.
  - `{"type":"human","id":…,"title":…,"say":[…],"link":…,"waiting":true}`: hand it to the person (section 3).
  - `{"type":"summary",…}`: the install is done. It has `workerUrl`, `connectorUrl`, `created`, `monthlyCost`, `minutes`, `humanSteps`, `next` and `uninstall`.
  - `{"type":"note","text":…}` and `{"type":"error","code":…,"message":…}`.
- **Exit codes:**
  - 0: done.
  - 1: failed. Read the error; usually you run the same command again.
  - 2: bad arguments.
  - 3: the person said no.
  - 20: waiting for the person. Run the same command again once they've done the step.
- **If your tool can't keep a process running,** add `--no-wait`. It still waits while the person uses the token page, because nothing can happen without the token. At Cloudflare-side steps (Zero Trust, Workers Paid) it exits with 20 instead of waiting. Re-run it when the person says they've done the step. The person then pastes the token again, so tell them to keep the Cloudflare tab open.

### Doctor

```
npx -y 10x-wiki doctor --json
```

It changes nothing, and it's safe to run at any time. You get one object: `{ green, version, install, checks[], next }`. Each check has `id`, `status` ("ok", "warn", "fail" or "skip"), `detail`, and for a problem `fix` (words) and `who` ("agent" or "person"). `next` is the one thing to do now. While an install is waiting for the person, `next` is that step's words. If the install process has stopped, `next` tells you to run install again.

### Resume

Running the same `install` command again is always safe. It checks Cloudflare and skips everything already done. It asks for the token again, because the installer never keeps one. If the person closed the Cloudflare tab that showed it, they can press **Roll** on that token in Cloudflare to get a new value.

## 3. What to tell the person at each step

Pass on the `say` lines from the `human` event. This table is what they say, so you know what's coming. Add nothing that contradicts them.

| `id` | When | What the person does | Then |
|---|---|---|---|
| `token` | First, every run | Opens the `127.0.0.1` link **in a browser on this computer**. There they press **Make the token on Cloudflare**, which opens Cloudflare with the boxes already ticked. They set **TTL → End date** to tomorrow, press **Review token**, then **Create token**, copy the token, and paste it **on the 127.0.0.1 page**. On a first install they also tick the cost statement and type their email. | The installer carries on. If Cloudflare refuses the token, the page says why and asks again. |
| `account` | The token sees several Cloudflare accounts | Chooses one on the page | Carries on |
| `zero_trust` | The account has no Zero Trust yet | Opens https://one.dash.cloudflare.com/. They choose a team name, choose the **Free** plan, and add a card. Cloudflare asks for one even on Free; it isn't charged. | The installer sees it within seconds and carries on |
| `workers_paid` | The account is on Workers Free | Opens the plans link, chooses **Workers Paid** (US$5 a month) and pays with their own card | The installer sees it and carries on |
| `plan_unknown` | The token can't read billing | Ticks "my account is on Workers Paid" on the page | Carries on |
| `connect` | After the summary | In Claude: **Settings → Connectors → Add custom connector**. Name: 10x Wiki. URL: the `connectorUrl`. Then **Add**, **Connect**, and **Continue** on the 10x Wiki page, then they sign in with their email and the code Cloudflare emails them (or Google, if they turned it on). | The installer sees the first sign-in and ends. Then ask them to ask Claude: "Use 10x Wiki whoami". It should answer with their email. |
| `uninstall_confirm` | Uninstall only | Makes the uninstall token, ticks that they have a copy of everything, and types the install's name, all on the page | Deletes |

**After the install,** tell the person in your own words, using the summary:
- their wiki's address (`workerUrl`) and the connector address (`connectorUrl`);
- the monthly cost, word for word from `monthlyCost`;
- to delete the Cloudflare token now, at https://dash.cloudflare.com/?to=/:account/api-tokens;
- that they can invite people from the wiki's Admin → People page;
- how long it took and how many steps were theirs (`minutes`, `humanSteps`).

**Done means:** `doctor --json` gives `"green": true`, and the person confirms Claude's `whoami` answered with their email.

## 4. When you're stuck

| You see | Do |
|---|---|
| The person says the 127.0.0.1 link doesn't open | You aren't on their computer, or the install stopped. Run `doctor --json`. If it says the install stopped, run install again for a new link. If you're on another machine, see section 1. |
| `cloudflare_token`: "Cloudflare didn't accept the token" | The token was copied only in part, deleted, or expired. They make a new one from the button. |
| `cloudflare_permission` | The token is from another account, or a box was unticked. They make it again from the button, in the right account. |
| "The workers.dev name … is taken" | Ask for another name, and run again with `--subdomain <name>`. |
| "already has a Worker called 10x-wiki, and it isn't 10x Wiki" | Run again with `--name <another name>`. Use the same `--name` for `doctor` and `uninstall` afterwards. |
| "The Worker didn't answer within 90 seconds" | Cloudflare is slow after a first deploy. Wait a minute, then run the same command again. |
| Exit 20 | A person step is pending. `doctor --json` shows which one. Tell them, wait for "done", and run again. |
| The person ticked "no" or closed the page | Exit 3. Ask whether they want to carry on. Don't push. |
| Anything else | Run `doctor --json` and follow `next`. If that doesn't help, show the person the error message (never a token) and point them to the manual guide. |

## 5. Removing it (only when asked)

1. Tell the person: "Removing 10x Wiki deletes every memory bank, page and its history, and it can't be undone. Please download a copy of everything first: open `<workerUrl>/admin/download` and press **Download everything**."
2. Run `npx -y 10x-wiki uninstall --json` (add `--name` if it isn't `10x-wiki`) in the background.
3. Its page asks for a separate uninstall token (it includes Artifacts Edit, to delete the memory banks' storage). On the page the person ticks that they have a copy of everything and types the name. If Cloudflare didn't tick **Artifacts → Edit** on the token form, the installer says so and deletes nothing. The person ticks it by hand and makes the token again.
4. Afterwards, pass on what it says it left in place: the Cloudflare account, Zero Trust, Workers Paid and the workers.dev name. Tell them how to stop paying for Workers Paid if nothing else needs it, and to delete the uninstall token.
