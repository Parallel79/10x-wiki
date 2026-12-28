/**
 * Responses with the web app's security headers (spec 7.1).
 */
import { DEFAULT_TERMS, type Terms } from "@10x-wiki/core";
import { documentHtml, type Frame } from "./views";
import { fillHtml, type Html } from "./html";

/**
 * spec 7.1. No inline script or style; scripts, connections, styles, fonts
 * and images only from this origin (images: our own icons; page images are
 * never loaded). Forms post only to us. Not framable. Never cached by a
 * shared cache, and not by the browser either: pages hold bundle content.
 */
export const CSP =
  "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

export function securityHeaders(): Headers {
  return new Headers({
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": CSP,
    "cache-control": "no-store, private",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "strict-transport-security": "max-age=31536000",
  });
}

/** A whole page with the security headers. `headers` adds to them (cookies, Location). */
export function page(status: number, title: string, main: Html, frame: Frame, headers?: Headers): Response {
  const h = securityHeaders();
  headers?.forEach((value, key) => (key === "set-cookie" ? undefined : h.set(key, value)));
  for (const cookie of headers?.getSetCookie?.() ?? []) h.append("set-cookie", cookie);
  return new Response(fillHtml(documentHtml(title, main, frame), frame.terms ?? DEFAULT_TERMS), { status, headers: h });
}

/** A piece of a page (the tree's levels) with the security headers, its words filled in (D75). */
export function fragment(markup: Html, terms: Terms = DEFAULT_TERMS): Response {
  return new Response(fillHtml(markup.value, terms), { status: 200, headers: securityHeaders() });
}

/** A 303 to a path on this site, after a form or for a moved page. */
export function redirect(location: string, headers?: Headers): Response {
  const h = securityHeaders();
  h.delete("content-type");
  headers?.forEach((value, key) => h.set(key, value));
  h.set("location", location);
  return new Response(null, { status: 303, headers: h });
}
