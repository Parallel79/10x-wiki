/**
 * Where a person changes what a connection may reach (D145): the links the
 * AI's texts carry. A link grants nothing. It opens a page in the web app
 * where the signed-in person confirms (D140).
 */
import type { BundleId, Principal } from "@10x-wiki/interfaces";

export interface ReachLinkDeps {
  /** The install's web address, such as https://wiki.example.com, when the host knows it. */
  webUrl?: string;
}

const base = (deps: ReachLinkDeps) => (deps.webUrl ? deps.webUrl.replace(/\/+$/, "") : null);

/** Connected apps, where the person presses Change. Null when the host gave no web address. */
export function connectionsUrl(deps: ReachLinkDeps): string | null {
  const web = base(deps);
  return web ? `${web}/account/connections` : null;
}

/**
 * The Allow page for this connection and bundle. Null when the host gave no
 * web address, or the connection's reach isn't kept in the registry yet
 * (D139): there's no grant id to name.
 */
export function allowUrl(deps: ReachLinkDeps, principal: Principal, bundle: BundleId): string | null {
  const web = base(deps);
  if (!web || !principal.connection) return null;
  return `${web}/account/connections/${encodeURIComponent(principal.connection)}/allow?bundle=${encodeURIComponent(bundle)}`;
}

/**
 * How the person lets this connection change a bundle, as one sentence: the
 * Allow link where there is one, otherwise Change under Connected apps.
 * Without a bundle, only Connected apps: a refusal must not show which
 * bundles exist. A sentence that ends in a link has no full stop, so
 * nothing copies it into the link.
 */
export function letItHint(deps: ReachLinkDeps, principal: Principal, bundle: BundleId | null): string {
  const allow = bundle === null ? null : allowUrl(deps, principal, bundle);
  if (allow) return `To let it, the person opens ${allow}`;
  const list = connectionsUrl(deps);
  return list ? `To let it, the person opens ${list} and presses Change.` : "To let it, the person presses Change under Connected apps in the web app.";
}
