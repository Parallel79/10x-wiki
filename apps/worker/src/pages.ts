import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { helpHref, type HelpTopic, type LicenceNotice } from "@10x-wiki/surface-web";

/** Everything that came from a client or a person is escaped. */
export const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * What every page here shows of the product: the wordmark and footer, from
 * the brand package via the host, and the asset version that busts the
 * stylesheet's cache. The host's page frame fits as it is.
 */
export interface Look {
  readonly licence: LicenceNotice;
  readonly version: string;
  /** The guide page the footer's Help opens (D163). Absent: connecting your AI, what these pages are about. */
  readonly help?: HelpTopic;
}

/**
 * Styles, fonts and icons come only from this Worker's own assets, the same
 * ones the web app uses; no inline style and no scripts.
 *
 * form-action also governs every redirect that follows a form submission
 * (Chrome enforces this), so a page whose form ends in a redirect elsewhere
 * must list those destinations. Only the consent page does (see consentPage).
 */
export const csp = (formTargets: readonly string[] = []) =>
  `default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; form-action ${["'self'", ...formTargets].join(" ")}; frame-ancestors 'none'; base-uri 'none'`;

const SECURITY_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": csp(),
  "x-frame-options": "DENY",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
};

/**
 * The web app's centred card (as on /sign-in), with its wordmark and footer.
 * Light only for now (docs/archive/AUTH-BRANDING.md): without data-theme these pages
 * would follow the system theme, as the web app does.
 */
function layout(title: string, body: string, look: Look, refresh?: string): string {
  const n = look.licence;
  const v = escape(look.version);
  return `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="referrer" content="no-referrer">${refresh ? `<meta http-equiv="refresh" content="0; url=${escape(refresh)}">` : ""}
<title>${escape(title)} · ${escape(n.productName)}</title>
<link rel="stylesheet" href="/assets/app.css?v=${v}">
<link rel="stylesheet" href="/assets/shell.css?v=${v}">
<link rel="icon" href="/assets/icons/favicon.svg" type="image/svg+xml">
</head><body><div class="app">
<main class="center full"><div class="message auth">
<a class="brand" href="/"><b><span>${escape(n.markLead)}</span> ${escape(n.markRest)}</b></a>
${body}
</div></main>
<footer class="foot"><p><a href="${escape(helpHref(look.help ?? "connectingYourAi"))}">Help</a></p>
<p>${escape(n.editionName)}</p>
<p>${escape(n.copyright)}</p>
<p>Licensed under <a href="${escape(n.licenseUrl)}">${escape(n.licenseId)}</a>. <a href="${escape(n.noticeUrl)}">Third-party notices</a>. <a href="${escape(n.sourceUrl)}">Source</a>. <a href="${escape(n.commercialUrl)}">Commercial licence</a>.</p></footer>
</div></body></html>`;
}

export function page(status: number, title: string, body: string, look: Look, headers?: Headers, formTargets?: readonly string[], refresh?: string): Response {
  const h = new Headers(headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) h.set(k, v);
  if (formTargets?.length) h.set("content-security-policy", csp(formTargets));
  return new Response(layout(title, body, look, refresh), { status, headers: h });
}

/**
 * The answer to a consent or reach form, back to the app (D179). Chrome holds
 * every redirect after a form to its form-action, so a 302 to the app breaks
 * when the app's address redirects again (www.cursor.com answers 308 to
 * cursor.com). A web address gets this page instead: it moves on by itself,
 * a new navigation that form-action doesn't cover, with a link if it doesn't.
 * A native app's private-use URI can't redirect again, so it keeps the 302.
 */
export function backToApp(to: string, headers: Headers, look: Look, connected: boolean): Response {
  const url = new URL(to);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    const h = new Headers(headers);
    h.set("Location", to);
    return new Response(null, { status: 302, headers: h });
  }
  const host = escape(url.host);
  return page(
    200,
    connected ? `Connected to ${url.host}` : "Not connected",
    `<h1>${connected ? `Connected to <strong>${host}</strong>` : "Not connected"}</h1>
<p>${connected ? "Taking you back to the app…" : `The connection was cancelled. Taking you back to <strong>${host}</strong>…`}</p>
<div class="actions"><a class="btn" href="${escape(to)}">Return to the app</a></div>`,
    look,
    headers,
    undefined,
    to,
  );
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
 * register an app called "Claude" (review ID1). The name it chose is a note
 * that says so. Sign-in may not ask for a code: the identity provider
 * remembers a sign-in for a while.
 *
 * `from` names what started connecting when the host alone isn't a web
 * address to check, as for an Obsidian device (D92).
 */
export function consentPage(details: ConsentDescription, handle: string, headers: Headers, signInUrl: string, look: Look, from?: string): Response {
  const host = escape(details.redirectHost);
  const product = escape(look.licence.productName);
  const named = details.clientDomain
    ? `It calls itself <strong>${escape(details.clientName)}</strong>, published by <strong>${escape(details.clientDomain)}</strong>.`
    : `It calls itself <strong>${escape(details.clientName)}</strong>. Any app can choose that name, so it proves nothing.`;
  const check = from
    ? `Continue only if you just started connecting ${escape(from)}.`
    : `Continue only if you just started connecting an AI app, and you expected <strong>${host}</strong>.`;
  const scopes = details.scope.map((s) => `<input type="hidden" name="scope" value="${escape(s)}">`).join("");
  return page(
    200,
    `Connect ${details.redirectHost}`,
    `<h1>Connect <strong>${host}</strong> to your ${product}?</h1>
<p>After you sign in, you choose what it can read and change. It can never do more than you can.</p>
${details.redirectIsLoopback ? '<p class="callout callout-warning"><strong>This sends access to an app on your computer.</strong> Continue only if you just started connecting from it.</p>' : ""}
<p>${check}</p>
<p class="note">${named}</p>
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">${scopes}
  <div class="actions"><button class="btn" name="decision" value="approve">Continue</button><button class="btn ghost" name="decision" value="deny">Cancel</button></div>
</form>`,
    look,
    headers,
    [...new Set([cspSource(signInUrl), cspSource(details.redirectUri)])],
  );
}

/** An app whose access goes to a host the install hasn't allowed (F4). Nothing is sent anywhere. */
export function hostNotAllowedPage(details: ConsentDescription, look: Look): Response {
  const host = escape(details.redirectHost);
  const product = escape(look.licence.productName);
  return page(
    403,
    "App not allowed",
    `<h1>This app can't connect to this ${product}</h1>
<p>It wants to send access to <strong>${host}</strong>, and this ${product} allows only the AI apps its admins chose.</p>
<p>If you trust it, ask an install admin to allow <strong>${host}</strong> under Admin → Settings. If you didn't start connecting an app just now, close this page: someone may be trying to get access to your ${product}.</p>`,
    look,
  );
}

export interface ReachChoice {
  readonly id: string;
  readonly name: string;
  readonly personal: boolean;
  /** The person's role lets them change it. */
  readonly writable: boolean;
  /** The skills bank: under "It may read" only (D156). */
  readonly skills?: boolean;
}

/**
 * After sign-in: what this connection may reach (F3). Read everything by
 * default; change only the person's personal bundle. It can never do more
 * than the person can. The answer redirects back to the app.
 */
export function reachPage(o: { host: string; email: string; one: string; many: string; bundles: readonly ReachChoice[]; action: string; redirectUri: string; headers: Headers; look: Look }): Response {
  const host = escape(o.host);
  const one = escape(o.one);
  const many = escape(o.many);
  const label = (b: ReachChoice) => `${escape(b.name)}${b.personal ? " (yours)" : ""}${b.skills ? ` <span class="small">(the company's skills: read only)</span>` : ""}`;
  const reads = o.bundles.map((b) => `<li><label class="choice"><input type="checkbox" name="read_bundle" value="${escape(b.id)}"> <span>${label(b)}</span></label></li>`).join("");
  const writable = o.bundles.filter((b) => b.writable);
  const writes = writable.length
    ? `<ul class="reach-list">${writable.map((b) => `<li><label class="choice"><input type="checkbox" name="write" value="${escape(b.id)}"${b.personal ? " checked" : ""}> <span>${label(b)}</span></label></li>`).join("")}</ul>`
    : `<p class="note">You can't change any ${many} yourself, so it can't either.</p>`;
  return page(
    200,
    `What may ${o.host} reach?`,
    `<h1>What may <strong>${host}</strong> reach?</h1>
<p>Signed in as <strong>${escape(o.email)}</strong>. It can never do more than you can.</p>
<form method="post" action="${escape(o.action)}">
<fieldset class="choices"><legend>It may read</legend>
  <label class="choice"><input type="radio" name="read" value="all" checked> <span>Every ${one} you can read, and any you're added to later</span></label>
  <label class="choice"><input type="radio" name="read" value="some"> <span>Only these, and those it may change:</span></label>
  ${reads ? `<ul class="reach-list">${reads}</ul>` : `<p class="note">You don't have any ${many} yet.</p>`}
</fieldset>
<fieldset class="choices"><legend>It may change</legend>
  ${writes}
  <p class="note">Its changes are saved as yours, and everyone in that ${one} sees them.</p>
</fieldset>
<p class="note">You can change this later under Connected apps.</p>
<div class="actions"><button class="btn" name="decision" value="approve">Connect</button><button class="btn ghost" name="decision" value="deny">Cancel</button></div>
</form>`,
    o.look,
    o.headers,
    [cspSource(o.redirectUri)],
  );
}

/** A refusal shown to the person, with a way back to the app that asked. */
export function refusalPage(title: string, message: string, look: Look, backTo?: string, headers?: Headers): Response {
  return page(
    403,
    title,
    `<h1>${escape(title)}</h1><p>${escape(message)}</p>
${backTo ? `<div class="actions"><a class="btn" href="${escape(backTo)}">Return to the app</a></div>` : ""}`,
    look,
    headers,
  );
}
