/**
 * What anyone can see of an install from outside, with no token: the
 * checks INSTALL-NOTES C1 does by hand, plus whether sign-in is set up
 * (the /setup page's header, D77) and whether the issuer answers.
 */
import type { Fetch } from "@10x-wiki/adapter-cloudflare-api";

export type Probe = { readonly ok: boolean; readonly detail: string };

async function quietly(run: () => Promise<Probe>, failed: string): Promise<Probe> {
  try {
    return await run();
  } catch {
    return { ok: false, detail: failed };
  }
}

/** /mcp refuses without a token and points to its OAuth metadata. */
export function mcpAnswers(fetch: Fetch, origin: string): Promise<Probe> {
  return quietly(async () => {
    const res = await fetch(`${origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    const challenge = res.headers.get("www-authenticate") ?? "";
    if (res.status === 401 && challenge.includes("resource_metadata=")) return { ok: true, detail: "The connector address answers and asks for sign-in." };
    return { ok: false, detail: `The connector address answered ${res.status}, not a sign-in request.` };
  }, "The Worker didn't answer.");
}

/** The OAuth server's metadata names this origin as the issuer. */
export function oauthMetadata(fetch: Fetch, origin: string): Promise<Probe> {
  return quietly(async () => {
    const res = await fetch(`${origin}/.well-known/oauth-authorization-server`);
    const body = res.ok ? ((await res.json()) as { issuer?: string }) : {};
    return body.issuer === origin ? { ok: true, detail: "Sign-in discovery is served." } : { ok: false, detail: "Sign-in discovery isn't served as it should be." };
  }, "Sign-in discovery didn't answer.");
}

/** "done", "needed", or null if the page didn't say (an install from before D77). */
export async function setupState(fetch: Fetch, origin: string): Promise<"done" | "needed" | null> {
  try {
    const res = await fetch(`${origin}/setup`);
    const said = res.headers.get("x-10x-wiki-setup");
    if (said === "done" || said === "needed") return said;
    const html = await res.text();
    if (html.includes("<title>Sign-in is set up")) return "done";
    if (html.includes("Set up sign-in")) return "needed";
    return null;
  } catch {
    return null;
  }
}

/** The Access issuer's OIDC discovery answers and names itself. */
export function issuerAnswers(fetch: Fetch, issuer: string): Promise<Probe> {
  return quietly(async () => {
    const res = await fetch(`${issuer}/.well-known/openid-configuration`);
    if (res.status === 404) return { ok: false, detail: "Cloudflare Access doesn't know this sign-in app any more. It may have been deleted." };
    const body = res.ok ? ((await res.json()) as { issuer?: string }) : {};
    return body.issuer === issuer ? { ok: true, detail: "Cloudflare Access answers for this install's sign-in app." } : { ok: false, detail: `Cloudflare Access answered ${res.status}.` };
  }, "Cloudflare Access didn't answer.");
}
