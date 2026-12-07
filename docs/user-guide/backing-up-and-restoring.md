# Keeping a copy of everything, and putting a bundle back

> The full user guide is now in [docs/guide](../guide/index.md). This page is kept for reference.

Source text for the admin guide. It is for install admins. The decisions behind it are D56–D59 in `docs/DECISIONS.md`; the rules are in spec section 10.

## Why you need your own copy
10x Wiki keeps bundles in Cloudflare's Artifacts storage, which is in beta. Nobody backs it up for you. A download every week is your copy outside Cloudflare.

The home page reminds install admins when nobody has downloaded a copy for 7 days.

## Download everything
1. Go to **Admin → Download**.
2. Choose **Download everything (zip)**.

The zip holds:
- a folder for each bundle, with its pages, sources (`raw/`), index and log, exactly as they are now;
- `manifest.json`: each bundle's name, description, owner, whether it is personal, and who belongs to it with which role;
- `audit-log.json`: the install's audit log;
- `README.txt`: what the zip is.

**It includes personal bundles**, like an export of every work mailbox. Each download is recorded in the audit log with your name and the time, and each personal bundle tells its owner this can happen.

Keep the zip somewhere safe: it may hold confidential notes. The download page shows when the last download was and who made it.

## A copy with its history (for someone who knows git)
The zip has each bundle as it is now. To copy one bundle with every change ever made to it:
1. On **Admin → Download**, choose the bundle under **Clone a bundle with its history**.
2. Choose **Get a clone link**.
3. Copy the command and run it in a terminal on a computer with git.

The command works for one hour, can only read, and is shown once. Getting one is recorded in the audit log. Anyone who has the command can copy the bundle until it expires, so don't paste it into a chat or a shared document.

## Put a bundle back from a zip
1. Go to **Admin → Download → Restore a bundle from a zip**.
2. Choose a zip that **Download everything** gave you, and choose **Restore**.
3. If the zip holds more than one bundle, pick one and choose the zip again.

What happens:
- The bundle comes back as a **new** bundle. Nothing already in your 10x Wiki changes. If a bundle with that name exists, the new one is called "*name* (restored *date*)".
- Its pages and sources arrive as one change, which shows in its history.
- People get their roles back if they are members of this 10x Wiki. Anyone who isn't is listed, so you can invite them and then give them their role.
- You don't get a role on it yourself by restoring it, just as for any bundle. Restoring is recorded in the audit log.

A zip that has been changed or damaged is refused in plain words, and nothing is created. The limit is 32 MB per zip; for a bigger download, make a zip of just the bundle's folder and `manifest.json`.
