> **Archived 28 December 2026.** A record, not instructions; paths in it may be old. Current: `docs/SPEC.md` section 7.1 and decisions D109 to D111.

# Sign-in pages: branding plan

*9 December 2026. Branch `shahed-p79/authentication-enhancements`.*

## What we found
The pages people see while connecting an AI app or Obsidian are ours, not Cloudflare's. They come from `apps/worker/src/pages.ts`:

| Page | Seen when |
|---|---|
| `consentPage` | Every Claude, ChatGPT or Obsidian connection |
| `reachPage` | After sign-in: what the app may read or change |
| `hostNotAllowedPage` | An app whose address the install doesn't allow |
| `refusalPage` | Not a member, an expired link, an app no longer allowed |
| `page()` in `worker.ts` | "Sign-in is not set up yet", "Not allowed" |

They carried their own inline style (system font, a generic blue button, no wordmark, no favicon) because their CSP allowed nothing but inline style. The web app's `/sign-in` and `/setup` pages already use the product look from `/assets/app.css`.

The only Cloudflare page is the Access email-code screen at `<team>.cloudflareaccess.com`. Its look (logo, colours, header, footer) is set on the Zero Trust organization, so it applies to every Access app in the customer's account.

## Decisions (answered 9 December)
- **Light mode** for these pages for now, set with `data-theme="light"`. The web app itself follows the system theme; removing that one attribute makes these pages do the same.
- **Cloudflare's email-code page:** guide-only. The guide explains how an admin can brand it in their own account. The installer never changes it.

## Steps

### A1. Same look as the web app (done, D109; deployed 9 December, version 29eafea3)
- CSP: `style-src 'self'; font-src 'self'; img-src 'self'`, no inline style, no scripts. `form-action` stays exactly as it is (the consent-page redirect fix in docs/IDENTITY.md).
- Link `/assets/app.css`, `/assets/shell.css` and the favicon.
- Each page sits in the `.center.full > .message` card with the brand wordmark (from the brand package, so a fork rebrands), `.btn` and `.btn.ghost`, and the web app's footer.
- **Done when:** every page in the table renders with the wordmark, app buttons and fonts; the CSP, form-redirect and rebrand tests pass; a test checks the auth pages allow no outside origin for styles, fonts or images and no inline style.

### A2. Wording and layout (done, D110; deployed 9 December, version 61fd43a9)
- Heading that names the app plainly, e.g. "Connect **Obsidian** to your 10x Wiki?", with "it calls itself…" as a muted note. The heading still names where access goes, not the app's chosen name (D89).
- Reach page: fieldsets as cards, large tap targets on a phone.

### A3. Live check
- Deploy, connect Claude, ChatGPT and Obsidian on desktop and phone. Add the checks to `docs/testing/manual-checks.md`.

### B. Cloudflare's email-code page (guide only; done, D111: `docs/guide/install/brand-the-sign-in-page.md`)
- A guide section: where to set the login page's logo, colours, header and footer in Zero Trust, with the logo from the company's own website (the install's assets are same-origin only, so Cloudflare's page can't show them). Says plainly that it changes every Access app in the account.
- Before writing it, check the current docs for the plan requirement and the per-app login page (`custom_pages`).
