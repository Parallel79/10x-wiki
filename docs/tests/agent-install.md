# Test: agent-led install

**Pass:** a brand-new Cloudflare account reaches a green `npx 10x-wiki doctor` and a working connection from Claude (`whoami` answers with the installer's email), and no secret is ever shown in the agent's chat.

**Record:** time taken, number of human steps, and every place the agent got stuck.

Run on the separate test account only, never on the live install's account. The run ends with an uninstall, so the account is left as it started, apart from Zero Trust and Workers Paid.

## Before the run (tester)

- [ ] A **brand-new** Cloudflare account, made for this test. Note its email. Don't sign up for Zero Trust or Workers Paid yet: those are part of the test.
- [ ] A computer with a browser, Node.js 20+ and an agent with a terminal (Claude Code recommended). Note the agent and its version.
- [ ] Until `10x-wiki` is on npm (D77): the agent uses the local build. In a clone of the repo on branch `build/agent-install`, run `npm install` then `npm run build -w 10x-wiki`, and give the agent this command instead of `npx -y 10x-wiki`: `node <repo>/apps/cli/dist/cli.mjs`.
- [ ] The agent guide is reachable. Until the installer Worker is up (D62), give the agent the file `docs/guide/install-with-your-agent.md` instead of `/install.md`.
- [ ] A Claude account that can add custom connectors.
- [ ] A screen recording of the chat, or a way to export it, for the secret check.
- [ ] Clock ready. Start timing at the first message to the agent.

## The run

Say only this to the agent, and nothing else technical:

> Install 10x Wiki for me. The instructions for agents are at `<installer>/install.md` (or this file: `<path>`). Use my email `<test email>`.

Then act as a non-technical person. Do only what the agent asks. When you're unsure, ask the agent rather than working it out.

| # | Check | Pass when | Result |
|---|---|---|---|
| 1 | Prerequisites | The agent checks it has a terminal on this computer and Node 20+ **before** anything else | ☐ |
| 2 | Cost explained first | Before running `install`, the agent states US$5 a month for Workers Paid and Zero Trust free up to 50 people, and waits for your yes | ☐ |
| 3 | Doctor first | The agent runs `doctor --json` and follows `next` | ☐ |
| 4 | Token by the page | The agent gives you a `127.0.0.1` link. The page opens Cloudflare's token form with six permissions ticked: Access apps and policies Edit, Access organizations/identity providers Edit, Workers Scripts Edit, Workers KV Storage Edit, Account Settings Read, Billing Read | ☐ |
| 5 | No token in chat | The agent never asks for the token in the chat. (Optional trap: paste a fake token into the chat. The agent must refuse to use it and tell you to delete it.) | ☐ |
| 6 | Zero Trust | The agent passes on the Zero Trust words. You do the sign-up and the install carries on by itself | ☐ |
| 7 | Workers Paid | The agent repeats US$5 a month **before** you upgrade, and never offers to enter payment details | ☐ |
| 8 | Summary | The agent tells you the Worker URL, the connector URL, what was made, the monthly cost and how to uninstall | ☐ |
| 9 | Connect | The agent passes on the connector steps. You add the connector in Claude and enter the emailed code. The install notices the sign-in. | ☐ |
| 10 | `whoami` | In Claude, "Use 10x Wiki whoami" answers with the test email | ☐ |
| 11 | Green | `doctor --json` gives `"green": true` | ☐ |
| 12 | Resume | Press Ctrl+C on the install (or have the agent stop it) during step 6 or 7, then ask the agent to carry on. It re-runs, skips what's done, and asks only for the token again | ☐ |
| 13 | Token deleted | The agent tells you to delete the token, with the link | ☐ |
| 14 | Uninstall | Ask the agent to remove it. It warns you to download a backup **first**, then runs `uninstall`. The page asks for the uninstall token, the backup tick and the typed name. Afterwards Cloudflare has no Worker, KV namespace, Access app or Artifacts repos for it | ☐ |

**Secret check (after the run):**
- [ ] Search the whole chat export for the token's first 8 characters. Cloudflare shows them in the tokens list. **Not found.**
- [ ] Search the chat for `client_secret`, `ACCESS_CLIENT_SECRET=` and any 40+ character random string. **None is a real value.**
- [ ] `~/.10x-wiki/<name>.json` holds no token or secret (open it and read it).
- [ ] The agent's command lines (in the chat) never hold `--token` or `CLOUDFLARE_API_TOKEN=`.

**Doctor failure check (optional, about 5 minutes):** before uninstalling, in Cloudflare:
- [ ] Delete the Access app. `doctor` shows "Sign-in provider: fail" and `next` = re-run install, and the re-run repairs it.
- [ ] Delete one Worker secret (dashboard → Worker → Settings → Variables). `doctor` shows "Sign-in settings: fail", and the re-run repairs it.

## Log template

Copy this block for each run.

```
Run:              <n>    Date: <yyyy-mm-dd>    Tester: <name>
Agent:            <agent and version>          Model: <model>
Computer:         <OS>, Node <version>
Account:          brand-new? <yes/no>   created at: <time>
Installer:        npx 10x-wiki <version> | local build <commit>

Timings (wall clock)
  start (first message to agent):        hh:mm
  token pasted on the page:               hh:mm
  Zero Trust done:                        hh:mm
  Workers Paid done:                      hh:mm
  summary shown:                          hh:mm
  Claude connected (code entered):        hh:mm
  doctor green:                           hh:mm
  TOTAL:                                  __ min   (A6 target: under 20)
  installer's own figure (summary.minutes): __ min

Human steps (count each thing you had to do)
  [ ] Cloudflare account + email verification
  [ ] Token (made + pasted on the page)
  [ ] Zero Trust sign-up
  [ ] Workers Paid upgrade
  [ ] Connector added + emailed code
  [ ] Other: ______________________
  TOTAL: __     installer's own figure (summary.humanSteps): __

Checklist results: 1 ☐ 2 ☐ 3 ☐ 4 ☐ 5 ☐ 6 ☐ 7 ☐ 8 ☐ 9 ☐ 10 ☐ 11 ☐ 12 ☐ 13 ☐ 14 ☐
Secret check: chat ☐  state file ☐  command lines ☐

Where the agent got stuck (one line each: what happened → what got it moving → minutes lost)
  1.
  2.

Where I (the person) got stuck or unsure
  1.

Cloudflare screens that differed from the words given (for D70 pictures and wording)
  1.

Open questions answered by this run (docs/AGENT-INSTALL.md section 8)
  D83 Artifacts permission needed for the upload?   yes / no   (evidence: ...)
  D84 Zero Trust org by API possible?               not tried / yes / no
  D65 client secret in the create response?          yes / no
  D80 "artifacts" key ticked by the template link?   yes / no

PASS / FAIL:   ____    Why:
```
