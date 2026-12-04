import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { MemberRegistry } from "@10x-wiki/adapter-member-registry";

/** Bindings and install settings. Settings are Worker secrets, never in the repo. */
export interface Env {
  /** OAuth clients, grants and tokens (hashed). Created by wrangler on first deploy. */
  OAUTH_KV: KVNamespace;
  /** The member registry: the only source of membership (D19). */
  MEMBERS: DurableObjectNamespace<MemberRegistry>;
  /** Injected by the OAuth library on every request. */
  OAUTH_PROVIDER: OAuthHelpers;

  /** Access for SaaS OIDC issuer: https://<team>.cloudflareaccess.com/cdn-cgi/access/sso/oidc/<client-id> */
  ACCESS_ISSUER?: string;
  ACCESS_CLIENT_ID?: string;
  ACCESS_CLIENT_SECRET?: string;
  /**
   * Comma-separated emails that seed the member registry on a never-seeded
   * install (the installer is the first admin, spec 5). Ignored afterwards.
   */
  INSTALL_ADMINS?: string;
}
