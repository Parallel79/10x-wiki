# Allow an AI app

**Who this is for:** install admins choosing which AI apps can connect.
**Role needed:** install admin.

An AI app connects by asking for people's access to be sent to its own address. Anyone can make an app and call it "Claude", so 10x Wiki goes by the address, not the name. Only apps at an address on this list can connect.

From the start the list is:
- `claude.ai` and `claude.com` (Claude on the web, desktop and phone)
- `chatgpt.com` (ChatGPT)

## Allow an address
1. Open the account menu → **Admin** → **Settings**.
2. Under **AI apps that may connect**, type the address in **Add an address**: the host name only, such as `cursor.sh`. No `https://`, path or port.
3. Press **Allow**.

**Claude Code and other apps on someone's computer** send access to `localhost`. Add `localhost` to let them connect. Anyone at your company could then connect such an app, so add it only if people need it.

## Stop allowing an address
1. In the same list, press **Remove** next to it.
2. New connections from that address are refused. Apps already connected stay connected: end them from each person's [Connected apps](../web/connected-apps.md), or ask people to.

## What you should see
- The audit log says who allowed or stopped each address. See [Read the audit log](read-the-audit-log.md).
- Someone connecting from an address not on the list sees "This app can't connect to this 10x Wiki", naming the address, before signing in.

## If it didn't work
- "Give a host name only, such as claude.ai": take out `https://`, any path, and any port.
- An app still can't connect: check the address on its "can't connect" page, and add exactly that. Addresses match exactly: `claude.ai` doesn't allow `app.claude.ai`.
