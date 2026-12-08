import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { MemberRegistry } from "@10x-wiki/adapter-member-registry";
import type { ChangeIndex } from "@10x-wiki/adapter-artifacts";
import type { BundleLock, DeviceLimit, SearchIndex } from "@10x-wiki/adapter-durable-objects";

/** Bindings and install settings. Settings are Worker secrets, never in the repo. */
export interface Env {
  /** OAuth clients, grants and tokens (hashed). Created by wrangler on first deploy. */
  OAUTH_KV: KVNamespace;
  /** The member registry: the only source of membership (D19). */
  MEMBERS: DurableObjectNamespace<MemberRegistry>;
  /** Bundles: one Artifacts repo each. */
  ARTIFACTS: Artifacts;
  /** Per bundle: the change index, a cache of the repo's history (rebuildable). */
  CHANGES: DurableObjectNamespace<ChangeIndex>;
  /** Per bundle: the lock that orders saves. */
  LOCKS: DurableObjectNamespace<BundleLock>;
  /** Per bundle: our search index (rebuildable from the repo). */
  SEARCH: DurableObjectNamespace<SearchIndex>;
  /** Per Obsidian device: its sync API rate limit (D93). */
  DEVICE_LIMITS: DurableObjectNamespace<DeviceLimit>;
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
  /**
   * AGPL §13. URL of this build's source tree. Unset means the upstream tag
   * for the version, with the git tree hash. A modified build sets this to
   * its own source.
   */
  SOURCE_URL?: string;
  /**
   * The installer that deployed this install (S8, D63): its /version.json
   * says which release is newest, and its /update applies it. A plain
   * setting the installer writes, not a secret. Absent on installs deployed
   * with wrangler.
   */
  INSTALLER_URL?: string;
}
