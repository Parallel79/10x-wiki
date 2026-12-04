import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";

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

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · 10x Wiki</title>
<style>
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
  body { max-width: 32rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5; }
  h1 { font-size: 1.4rem; }
  .muted { opacity: .75; font-size: .9rem; }
  .warn { border-left: 3px solid #c80; padding-left: .75rem; }
  button, .button { font: inherit; padding: .55rem 1.1rem; border-radius: .4rem; border: 1px solid currentColor; background: none; color: inherit; cursor: pointer; text-decoration: none; display: inline-block; }
  button[value=approve] { background: #1a56db; border-color: #1a56db; color: #fff; }
</style></head><body>${body}</body></html>`;
}

export function page(status: number, title: string, body: string, headers?: Headers, formTargets?: readonly string[]): Response {
  const h = new Headers(headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) h.set(k, v);
  if (formTargets?.length) h.set("content-security-policy", csp(formTargets));
  return new Response(layout(title, body), { status, headers: h });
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
 */
export function consentPage(details: ConsentDescription, handle: string, headers: Headers, signInUrl: string): Response {
  const name = escape(details.clientName);
  const origin = details.clientDomain
    ? `Published by <strong>${escape(details.clientDomain)}</strong>.`
    : "This app registered itself; its name is not verified.";
  const scopes = details.scope.map((s) => `<input type="hidden" name="scope" value="${escape(s)}">`).join("");
  return page(
    200,
    `Connect ${details.clientName}`,
    `<h1>Connect ${name} to your 10x Wiki?</h1>
<p>${origin} Access will be sent to <strong>${escape(details.redirectHost)}</strong>.</p>
${details.redirectIsLoopback ? '<p class="warn"><strong>This sends access to an app on your computer.</strong> Continue only if you just started connecting from it.</p>' : ""}
<p>Next you will confirm your email with a one-time code.</p>
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">${scopes}
  <p><button name="decision" value="approve">Continue</button> <button name="decision" value="deny">Cancel</button></p>
</form>`,
    headers,
    [...new Set([cspSource(signInUrl), cspSource(details.redirectUri)])],
  );
}

/** A refusal shown to the person, with a way back to the app that asked. */
export function refusalPage(title: string, message: string, backTo?: string, headers?: Headers): Response {
  return page(
    403,
    title,
    `<h1>${escape(title)}</h1><p>${escape(message)}</p>
${backTo ? `<p><a class="button" href="${escape(backTo)}">Return to the app</a></p>` : ""}`,
    headers,
  );
}
