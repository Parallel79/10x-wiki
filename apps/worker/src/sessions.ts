import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { Principal } from "@10x-wiki/interfaces";

/**
 * Our sessions are OAuth grants held by @cloudflare/workers-oauth-provider in
 * OAUTH_KV. Grant user ids are stored in KV key names unencrypted, so we key
 * them by a hash of the email rather than the email itself.
 */
export async function sessionUserId(principal: Principal): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`10x-wiki:person:${principal.id}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Ends every grant, and with it every access and refresh token, the person holds. */
export async function endAllSessions(oauth: OAuthHelpers, principal: Principal): Promise<number> {
  const userId = await sessionUserId(principal);
  let ended = 0;
  let cursor: string | undefined;
  do {
    const page = await oauth.listUserGrants(userId, cursor ? { cursor } : {});
    for (const grant of page.items) {
      await oauth.revokeGrant(grant.id, userId);
      ended++;
    }
    cursor = page.cursor;
  } while (cursor);
  return ended;
}

export async function countSessions(oauth: OAuthHelpers, principal: Principal): Promise<number> {
  const page = await oauth.listUserGrants(await sessionUserId(principal));
  return page.items.length;
}
