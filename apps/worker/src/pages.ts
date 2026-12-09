import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import type { LicenceNotice } from "@10x-wiki/surface-web";

/** Everything that came from a client or a person is escaped. */
export const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * form-action also governs every redirect that follows a form submission
 * (Chrome enforces this), so a page whose form ends in a redirect elsewhere
 * must list those destinations. Only the consent page does (see consentPage).
 */
const csp = (formTargets: readonly string[] = []) =>
  `default-src 'none'; style-src 'unsafe-inline'; form-action ${["'self'", ...formTargets].join(" ")}; frame-ancestors 'none'; base-uri 'none'`;

const SECURITY_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": csp(),
  "x-frame-options": "DENY",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
};

function layout(title: string, body: string, notice?: LicenceNotice): string {
  const product = notice ? ` · ${escape(notice.editionName)}` : "";
  const foot = notice
    ? `<footer class="muted"><p>${escape(notice.editionName)}</p><p>${escape(notice.copyright)}</p><p>Licensed under <a href="${escape(notice.licenseUrl)}">${escape(notice.licenseId)}</a>. <a href="${escape(notice.noticeUrl)}">Third-party notices</a>. <a href="${escape(notice.sourceUrl)}">Source</a>. <a href="${escape(notice.commercialUrl)}">Commercial licence</a>.</p></footer>`
    : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}${product}</title>
<style>
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
  body { max-width: 32rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5; }
  h1 { font-size: 1.4rem; }
  .muted { opacity: .75; font-size: .9rem; }
  .warn { border-left: 3px solid #c80; padding-left: .75rem; }
  button, .button { font: inherit; padding: .55rem 1.1rem; border-radius: .4rem; border: 1px solid currentColor; background: none; color: inherit; cursor: pointer; text-decoration: none; display: inline-block; }
  button[value=approve] { background: #1a56db; border-color: #1a56db; color: #fff; }
  fieldset { border: 1px solid #8884; border-radius: .4rem; margin: 1rem 0; }
  ul.choices { list-style: none; padding-left: 1.5rem; margin: .25rem 0; }
  footer { margin-top: 2.5rem; }
  footer a { color: inherit; }
</style></head><body>${body}${foot}</body></html>`;
}

export function page(status: number, title: string, body: string, headers?: Headers, formTargets?: readonly string[], notice?: LicenceNotice): Response {
  const h = new Headers(headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) h.set(k, v);
  if (formTargets?.length) h.set("content-security-policy", csp(formTargets));
  return new Response(layout(title, body, notice), { status, headers: h });
}

/** A CSP source for where a URL points: its origin, or its scheme for a native app's private-use URI. */
export function cspSource(url: string): string {
  const u = new URL(url);
  return u.origin !== "null" ? u.origin : u.protocol;
}

/**
 * The consent form's answer redirects either to the identity provider
 * (Continue) or back to the app (Cancel), so both destinations are allowed
 * as form targets, and nothing else.
 *
 * The heading names where access goes, not the app's name: anyone can
 * register an app called "Claude" (review ID1). Sign-in may not ask for a
 * code: the identity provider remembers a sign-in for a while.
 */
export function consentPage(details: ConsentDescription, handle: string, headers: Headers, signInUrl: string, notice: LicenceNotice, what = "an AI app"): Response {
  const host = escape(details.redirectHost);
  const product = escape(notice.productName);
  const origin = details.clientDomain
    ? `It calls itself <strong>${escape(details.clientName)}</strong>, published by <strong>${escape(details.clientDomain)}</strong>.`
    : `It calls itself <strong>${escape(details.clientName)}</strong>. Any app can choose that name, so it proves nothing.`;
  const scopes = details.scope.map((s) => `<input type="hidden" name="scope" value="${escape(s)}">`).join("");
  return page(
    200,
    `Send access to ${details.redirectHost}`,
    `<h1>Send access to your ${product} to <strong>${host}</strong>?</h1>
<p>${origin}</p>
${details.redirectIsLoopback ? '<p class="warn"><strong>This sends access to an app on your computer.</strong> Continue only if you just started connecting from it.</p>' : ""}
<p>Continue only if you started connecting ${escape(what)} just now, and you expected <strong>${host}</strong>. After you sign in, you choose what it can reach.</p>
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">${scopes}
  <p><button name="decision" value="approve">Continue</button> <button name="decision" value="deny">Cancel</button></p>
</form>`,
    headers,
    [...new Set([cspSource(signInUrl), cspSource(details.redirectUri)])],
    notice,
  );
}

/** An app whose access goes to a host the install hasn't allowed (F4). Nothing is sent anywhere. */
export function hostNotAllowedPage(details: ConsentDescription, notice: LicenceNotice): Response {
  const host = escape(details.redirectHost);
  const product = escape(notice.productName);
  return page(
    403,
    "App not allowed",
    `<h1>This app can't connect to this ${product}</h1>
<p>It wants to send access to <strong>${host}</strong>, and this ${product} allows only the AI apps its admins chose.</p>
<p>If you trust it, ask an install admin to allow <strong>${host}</strong> under Admin → Settings. If you didn't start connecting an app just now, close this page: someone may be trying to get access to your ${product}.</p>`,
    undefined,
    undefined,
    notice,
  );
}

export interface ReachChoice {
  readonly id: string;
  readonly name: string;
  readonly personal: boolean;
  /** The person's role lets them change it. */
  readonly writable: boolean;
}

/**
 * After sign-in: what this connection may reach (F3). Read everything by
 * default; change only the person's personal bundle. It can never do more
 * than the person can. The answer redirects back to the app.
 */
export function reachPage(o: { host: string; email: string; one: string; many: string; bundles: readonly ReachChoice[]; action: string; redirectUri: string; headers: Headers; notice: LicenceNotice }): Response {
  const host = escape(o.host);
  const one = escape(o.one);
  const many = escape(o.many);
  const label = (b: ReachChoice) => `${escape(b.name)}${b.personal ? " (yours)" : ""}`;
  const reads = o.bundles.map((b) => `<li><label><input type="checkbox" name="read_bundle" value="${escape(b.id)}"> ${label(b)}</label></li>`).join("");
  const writable = o.bundles.filter((b) => b.writable);
  const writes = writable.length
    ? `<ul class="choices">${writable.map((b) => `<li><label><input type="checkbox" name="write" value="${escape(b.id)}"${b.personal ? " checked" : ""}> ${label(b)}</label></li>`).join("")}</ul>`
    : `<p class="muted">You can't change any ${many} yourself, so it can't either.</p>`;
  return page(
    200,
    `What may ${o.host} reach?`,
    `<h1>What may <strong>${host}</strong> reach?</h1>
<p class="muted">Signed in as ${escape(o.email)}. It can never do more than you can. To change this later, disconnect it under Connected apps and connect again.</p>
<form method="post" action="${escape(o.action)}">
<fieldset><legend>It may read</legend>
  <p><label><input type="radio" name="read" value="all" checked> Every ${one} you can read, and any you're added to later</label></p>
  <p><label><input type="radio" name="read" value="some"> Only these, and those it may change:</label></p>
  ${reads ? `<ul class="choices">${reads}</ul>` : `<p class="muted">You don't have any ${many} yet.</p>`}
</fieldset>
<fieldset><legend>It may change</legend>
  ${writes}
  <p class="muted">Its changes are saved as yours, and everyone in that ${one} sees them.</p>
</fieldset>
<p><button name="decision" value="approve">Connect</button> <button name="decision" value="deny">Cancel</button></p>
</form>`,
    o.headers,
    [cspSource(o.redirectUri)],
    o.notice,
  );
}

/** A refusal shown to the person, with a way back to the app that asked. */
export function refusalPage(title: string, message: string, backTo?: string, headers?: Headers, notice?: LicenceNotice): Response {
  return page(
    403,
    title,
    `<h1>${escape(title)}</h1><p>${escape(message)}</p>
${backTo ? `<p><a class="button" href="${escape(backTo)}">Return to the app</a></p>` : ""}`,
    headers,
    undefined,
    notice,
  );
}
