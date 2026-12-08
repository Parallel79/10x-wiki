import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { INSTALL, type Permissions, type Principal, type Reach, type SessionInfo } from "@10x-wiki/interfaces";
import { brand } from "@10x-wiki/brand";

/**
 * Our sessions are OAuth grants held by @cloudflare/workers-oauth-provider in
 * OAUTH_KV. Each grant belongs to the person's member id from the member
 * registry: random, so KV key names say nothing about who is connected
 * (security review ID8). Grants from before were keyed by a hash of the
 * email; they no longer carry a valid session key (F12), so they're refused
 * and expire on their own.
 */

/** The member id a person's grants are kept under, or null if they aren't a member. */
export async function sessionOwner(permissions: Permissions, principal: Principal): Promise<string | null> {
  const members = await permissions.listMembers({ principal, credential: null }, INSTALL);
  return members.find((m) => m.email === principal.email.toLowerCase())?.id ?? null;
}

/** Ends every grant, and with it every access and refresh token, kept under this member id. */
export async function endAllSessions(oauth: OAuthHelpers, member: string): Promise<number> {
  let ended = 0;
  let cursor: string | undefined;
  do {
    const page = await oauth.listUserGrants(member, cursor ? { cursor } : {});
    for (const grant of page.items) {
      await oauth.revokeGrant(grant.id, member);
      ended++;
    }
    cursor = page.cursor;
  } while (cursor);
  return ended;
}

/** What we keep, unencrypted, beside each grant: enough to list it (F4). Never content, never who. */
export interface GrantMetadata {
  readonly provider: string;
  readonly kind: "app" | "web" | "device";
  /** An AI app's or a device's scope (F3), as bundle ids. */
  readonly reach?: Reach;
  /** A device's label, as core cleaned it: "Obsidian on Ana's MacBook" (plugin spec S-4). */
  readonly label?: string;
}

/** Where an Obsidian device's access goes (plugin spec 6): the plugin's own obsidian:// address. */
export const DEVICE_REDIRECT = "obsidian://10x-wiki-auth";
/** What the web app and the consent page call a device's destination. */
export const DEVICE_HOST = "Obsidian";

/** Every grant kept under this member id, as sessions to show (F4). */
export async function listSessions(oauth: OAuthHelpers, member: string): Promise<SessionInfo[]> {
  const out: SessionInfo[] = [];
  const names = new Map<string, string>();
  let cursor: string | undefined;
  do {
    const page = await oauth.listUserGrants(member, cursor ? { cursor } : {});
    for (const g of page.items) {
      if (!names.has(g.clientId) && (g.metadata as Partial<GrantMetadata> | undefined)?.kind !== "device") names.set(g.clientId, (await oauth.lookupClient(g.clientId).catch(() => null))?.clientName ?? "An app");
      const meta = (g.metadata ?? {}) as Partial<GrantMetadata>;
      const kind = meta.kind === "web" ? "web" : meta.kind === "device" ? "device" : "app";
      out.push({
        id: g.id,
        kind,
        app: kind === "web" ? `${brand.productName} web app` : kind === "device" ? (meta.label ?? DEVICE_HOST) : names.get(g.clientId)!,
        host: kind === "device" ? DEVICE_HOST : hostOf(g.redirectUri),
        created: new Date(g.createdAt * 1000).toISOString(),
        expires: g.expiresAt ? new Date(g.expiresAt * 1000).toISOString() : null,
        reach: kind !== "web" && meta.reach ? meta.reach : null,
      });
    }
    cursor = page.cursor;
  } while (cursor);
  return out;
}

/** Ends one grant, if it's kept under this member id. */
export async function endSession(oauth: OAuthHelpers, member: string, grant: string): Promise<boolean> {
  const mine = (await listSessions(oauth, member)).some((s) => s.id === grant);
  if (mine) await oauth.revokeGrant(grant, member);
  return mine;
}

/** Where a redirect address sends access: its host, or the whole address for a native app's private scheme. */
export function hostOf(uri: string | undefined): string {
  if (!uri) return "unknown";
  try {
    const u = new URL(uri);
    return u.hostname || uri;
  } catch {
    return "unknown";
  }
}
