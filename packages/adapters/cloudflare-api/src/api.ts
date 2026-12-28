/**
 * A small client for the Cloudflare REST API (v4), with fetch and nothing
 * else: no SDK. Only the calls setup, the doctor and the installer need.
 * Every call was checked against the current API reference (D63).
 *
 * The token is used for the calls of one request and dropped: never stored,
 * logged or put in an error message or an address.
 */

export const API_BASE = "https://api.cloudflare.com/client/v4";

export type CloudflareErrorKind = "token" | "permission" | "not_found" | "conflict" | "bad_request" | "unavailable";

/** A refused or failed API call, in plain words. Never holds the token. */
export class CloudflareError extends Error {
  override readonly name = "CloudflareError";
  constructor(
    readonly kind: CloudflareErrorKind,
    message: string,
    /** Cloudflare's own error codes, for the log (codes only). */
    readonly codes: readonly number[] = [],
    readonly status = 0,
  ) {
    super(message);
  }
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

interface Envelope<T> {
  success: boolean;
  errors?: { code: number; message: string }[];
  result: T;
  result_info?: { cursor?: string; page?: number; total_pages?: number };
}

export interface Account {
  readonly id: string;
  readonly name: string;
}

export interface AccessOrganization {
  readonly name: string;
  /** The team domain, such as acme.cloudflareaccess.com. */
  readonly auth_domain: string;
}

export interface IdentityProvider {
  readonly id: string;
  readonly name: string;
  readonly type: string;
}

export interface AccessPolicy {
  readonly id: string;
  readonly name: string;
  readonly decision: string;
  readonly include?: readonly Record<string, unknown>[];
}

export interface SaasApp {
  readonly auth_type?: string;
  readonly client_id?: string;
  /** Only in the response to create. */
  readonly client_secret?: string;
  readonly redirect_uris?: readonly string[];
  readonly scopes?: readonly string[];
  readonly grant_types?: readonly string[];
  readonly allow_pkce_without_client_secret?: boolean;
}

export interface AccessApp {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly saas_app?: SaasApp;
  readonly allowed_idps?: readonly string[];
  readonly auto_redirect_to_identity?: boolean;
  readonly policies?: readonly { readonly id: string }[];
}

export interface Subscription {
  readonly rate_plan?: { readonly id?: string; readonly public_name?: string };
  readonly state?: string;
}

export interface ScriptBinding {
  readonly name: string;
  readonly type: string;
  readonly [key: string]: unknown;
}

export interface ScriptSettings {
  readonly bindings?: readonly ScriptBinding[];
  readonly compatibility_date?: string;
}

export interface KvNamespace {
  readonly id: string;
  readonly title: string;
}

export interface ArtifactRepo {
  readonly name: string;
}

export interface AssetFile {
  /** The address path, such as /assets/app.css. */
  readonly path: string;
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

export interface ScriptModule {
  readonly name: string;
  readonly content: string;
  readonly type: "application/javascript+module" | "application/source-map";
}

const onlyIdNameType = ({ id, name, type }: IdentityProvider): IdentityProvider => ({ id, name, type });

export class CloudflareApi {
  private readonly fetcher: Fetch;
  private readonly base: string;

  constructor(
    private readonly token: string,
    options: { fetch?: Fetch; base?: string } = {},
  ) {
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) throw new CloudflareError("token", "That doesn't look like a Cloudflare API token. Copy the whole token from Cloudflare and paste it again.");
    this.fetcher = options.fetch ?? ((i, init) => fetch(i, init));
    this.base = options.base ?? API_BASE;
  }

  // ── Accounts and the Workers address ──────────────────────────────────

  /** The accounts this token can act in. */
  accounts(): Promise<Account[]> {
    return this.all<Account>("/accounts");
  }

  /** The account's workers.dev name, or null if it has never chosen one. */
  async workersSubdomain(account: string): Promise<string | null> {
    try {
      const r = await this.call<{ subdomain?: string | null }>("GET", `/accounts/${seg(account)}/workers/subdomain`);
      return r.subdomain || null;
    } catch (error) {
      if (error instanceof CloudflareError && error.kind === "not_found") return null;
      throw error;
    }
  }

  async setWorkersSubdomain(account: string, subdomain: string): Promise<void> {
    await this.call("PUT", `/accounts/${seg(account)}/workers/subdomain`, { subdomain });
  }

  /** The Worker's settings (its bindings), or null if the account has no Worker by that name. */
  async scriptSettings(account: string, script: string): Promise<ScriptSettings | null> {
    try {
      return await this.call<ScriptSettings>("GET", `/accounts/${seg(account)}/workers/scripts/${seg(script)}/settings`);
    } catch (error) {
      if (error instanceof CloudflareError && error.kind === "not_found") return null;
      throw error;
    }
  }

  /** Sets one Worker secret. Each call deploys a new version of the Worker with it. */
  async putSecret(account: string, script: string, name: string, text: string): Promise<void> {
    await this.call("PUT", `/accounts/${seg(account)}/workers/scripts/${seg(script)}/secrets`, { name, text, type: "secret_text" });
  }

  /** The names of the Worker's secrets (never their values). */
  async secretNames(account: string, script: string): Promise<string[]> {
    const list = await this.call<{ name: string }[]>("GET", `/accounts/${seg(account)}/workers/scripts/${seg(script)}/secrets`);
    return list.map((s) => s.name);
  }

  /** Puts the Worker on <script>.<subdomain>.workers.dev; preview addresses stay off. */
  async enableWorkersDev(account: string, script: string): Promise<void> {
    await this.call("POST", `/accounts/${seg(account)}/workers/scripts/${seg(script)}/subdomain`, { enabled: true, previews_enabled: false });
  }

  /**
   * Deletes the Worker. `force` also deletes the Durable Object namespaces
   * it implements (API reference, Delete script). Already gone counts as done.
   */
  async deleteScript(account: string, script: string): Promise<void> {
    await this.gone(() => this.call("DELETE", `/accounts/${seg(account)}/workers/scripts/${seg(script)}?force=true`));
  }

  async subscriptions(account: string): Promise<Subscription[]> {
    return this.call<Subscription[]>("GET", `/accounts/${seg(account)}/subscriptions`);
  }

  // ── KV ────────────────────────────────────────────────────────────────

  kvNamespaces(account: string): Promise<KvNamespace[]> {
    return this.all<KvNamespace>(`/accounts/${seg(account)}/storage/kv/namespaces`);
  }

  createKvNamespace(account: string, title: string): Promise<KvNamespace> {
    return this.call<KvNamespace>("POST", `/accounts/${seg(account)}/storage/kv/namespaces`, { title });
  }

  /** Deletes the namespace and every key in it. Already gone counts as done. */
  async deleteKvNamespace(account: string, namespace: string): Promise<void> {
    await this.gone(() => this.call("DELETE", `/accounts/${seg(account)}/storage/kv/namespaces/${seg(namespace)}`));
  }

  /** Up to `limit` key names under `prefix` (names only, never values). */
  async kvKeyNames(account: string, namespace: string, prefix: string, limit = 10): Promise<string[]> {
    const q = `?prefix=${encodeURIComponent(prefix)}&limit=${Math.max(10, Math.min(1000, limit))}`;
    const keys = await this.call<{ name: string }[]>("GET", `/accounts/${seg(account)}/storage/kv/namespaces/${seg(namespace)}/keys${q}`);
    return (keys ?? []).map((k) => k.name);
  }

  // ── Access (Zero Trust) ───────────────────────────────────────────────

  /** The Zero Trust organization, or null if the account hasn't signed up for Zero Trust. */
  async accessOrganization(account: string): Promise<AccessOrganization | null> {
    try {
      const org = await this.call<AccessOrganization | null>("GET", `/accounts/${seg(account)}/access/organizations`);
      return org && org.auth_domain ? org : null;
    } catch (error) {
      if (error instanceof CloudflareError && (error.kind === "not_found" || error.kind === "bad_request")) return null;
      throw error;
    }
  }

  /**
   * The account's login methods. Only the id, name and type are kept:
   * Cloudflare's answer has each method's settings, which may hold a
   * client secret, and nothing here may see one (PAR-93).
   */
  async identityProviders(account: string): Promise<IdentityProvider[]> {
    return (await this.all<IdentityProvider>(`/accounts/${seg(account)}/access/identity_providers`)).map(onlyIdNameType);
  }

  async createOneTimePin(account: string): Promise<IdentityProvider> {
    return onlyIdNameType(await this.call<IdentityProvider>("POST", `/accounts/${seg(account)}/access/identity_providers`, { type: "onetimepin", name: "One-time PIN", config: {} }));
  }

  accessPolicies(account: string): Promise<AccessPolicy[]> {
    return this.all<AccessPolicy>(`/accounts/${seg(account)}/access/policies`);
  }

  createAllowEveryonePolicy(account: string, name: string): Promise<AccessPolicy> {
    return this.call<AccessPolicy>("POST", `/accounts/${seg(account)}/access/policies`, { name, decision: "allow", include: [{ everyone: {} }] });
  }

  accessApps(account: string): Promise<AccessApp[]> {
    return this.all<AccessApp>(`/accounts/${seg(account)}/access/apps`);
  }

  createAccessApp(account: string, app: Record<string, unknown>): Promise<AccessApp> {
    return this.call<AccessApp>("POST", `/accounts/${seg(account)}/access/apps`, app);
  }

  async deleteAccessApp(account: string, app: string): Promise<void> {
    await this.call("DELETE", `/accounts/${seg(account)}/access/apps/${seg(app)}`);
  }

  async deleteAccessPolicy(account: string, policy: string): Promise<void> {
    await this.gone(() => this.call("DELETE", `/accounts/${seg(account)}/access/policies/${seg(policy)}`));
  }

  async deleteIdentityProvider(account: string, idp: string): Promise<void> {
    await this.gone(() => this.call("DELETE", `/accounts/${seg(account)}/access/identity_providers/${seg(idp)}`));
  }

  // ── Artifacts (REST API) ──────────────────────────────────────────────

  /** The repos in a namespace; none if the namespace doesn't exist (yet). */
  async artifactRepos(account: string, namespace: string): Promise<ArtifactRepo[]> {
    const out: ArtifactRepo[] = [];
    let cursor: string | undefined;
    try {
      for (let i = 0; i < 50; i++) {
        const q = `?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const { result, info } = await this.envelope<ArtifactRepo[]>("GET", `/accounts/${seg(account)}/artifacts/namespaces/${seg(namespace)}/repos${q}`);
        out.push(...(result ?? []));
        cursor = info?.cursor || undefined;
        if (!cursor || !(result ?? []).length) break;
      }
    } catch (error) {
      if (error instanceof CloudflareError && error.kind === "not_found") return [];
      throw error;
    }
    return out;
  }

  async deleteArtifactRepo(account: string, namespace: string, repo: string): Promise<void> {
    await this.gone(() => this.call("DELETE", `/accounts/${seg(account)}/artifacts/namespaces/${seg(namespace)}/repos/${seg(repo)}`));
  }

  /** The namespace must be empty first (409 otherwise). */
  async deleteArtifactNamespace(account: string, namespace: string): Promise<void> {
    await this.gone(() => this.call("DELETE", `/accounts/${seg(account)}/artifacts/namespaces/${seg(namespace)}`));
  }

  // ── Deploying a Worker (the installer) ────────────────────────────────

  /**
   * Static assets, the documented way: a manifest of hashes, then the files
   * Cloudflare asks for, in its buckets. Returns the completion token for
   * the script upload.
   */
  async uploadAssets(account: string, script: string, files: readonly AssetFile[]): Promise<string> {
    const manifest: Record<string, { hash: string; size: number }> = {};
    const byHash = new Map<string, AssetFile>();
    for (const f of files) {
      const hash = await assetHash(f);
      manifest[f.path] = { hash, size: f.bytes.length };
      byHash.set(hash, f);
    }
    const session = await this.call<{ jwt: string; buckets?: string[][] }>("POST", `/accounts/${seg(account)}/workers/scripts/${seg(script)}/assets-upload-session`, { manifest });
    let completion = session.jwt;
    for (const bucket of session.buckets ?? []) {
      if (!bucket.length) continue;
      const form = new FormData();
      for (const hash of bucket) {
        const f = byHash.get(hash);
        if (!f) throw new CloudflareError("bad_request", "Cloudflare asked for a file that isn't in this release.");
        form.append(hash, new File([base64(f.bytes)], hash, { type: f.contentType }));
      }
      const r = await this.raw<{ jwt?: string }>("POST", `/accounts/${seg(account)}/workers/assets/upload?base64=true`, form, session.jwt);
      if (r.jwt) completion = r.jwt;
    }
    return completion;
  }

  /** Uploads and deploys a module Worker. */
  async uploadScript(account: string, script: string, metadata: Record<string, unknown>, modules: readonly ScriptModule[]): Promise<{ id?: string }> {
    const form = new FormData();
    form.set("metadata", JSON.stringify(metadata));
    for (const m of modules) form.set(m.name, new File([m.content], m.name, { type: m.type }));
    return this.raw("PUT", `/accounts/${seg(account)}/workers/scripts/${seg(script)}`, form);
  }

  // ── Plumbing ──────────────────────────────────────────────────────────

  /** A delete that finds nothing to delete has done its job. */
  private async gone(run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (error) {
      if (error instanceof CloudflareError && error.kind === "not_found") return;
      throw error;
    }
  }

  private call<T>(method: string, path: string, body?: unknown): Promise<T> {
    return this.raw<T>(method, path, body === undefined ? undefined : JSON.stringify(body));
  }

  private async all<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= 20; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const { result, info } = await this.envelope<T[]>("GET", `${path}${sep}page=${page}&per_page=50`);
      out.push(...(result ?? []));
      if (!info?.total_pages || page >= info.total_pages) break;
    }
    return out;
  }

  private async raw<T>(method: string, path: string, body?: BodyInit, bearer?: string): Promise<T> {
    return (await this.envelope<T>(method, path, body, bearer)).result;
  }

  private async envelope<T>(method: string, path: string, body?: BodyInit, bearer?: string): Promise<{ result: T; info: Envelope<T>["result_info"] }> {
    const headers: Record<string, string> = { authorization: `Bearer ${bearer ?? this.token}` };
    if (typeof body === "string") headers["content-type"] = "application/json";
    let res: Response;
    try {
      res = await this.fetcher(`${this.base}${path}`, { method, headers, ...(body !== undefined ? { body } : {}) });
    } catch {
      throw new CloudflareError("unavailable", "Cloudflare didn't answer. Try again in a minute.");
    }
    let parsed: Envelope<T> | null = null;
    try {
      parsed = (await res.json()) as Envelope<T>;
    } catch {
      parsed = null;
    }
    if (res.ok && parsed?.success !== false) return { result: (parsed?.result ?? null) as T, info: parsed?.result_info };
    const codes = (parsed?.errors ?? []).map((e) => e.code).filter((c) => typeof c === "number");
    throw classify(res.status, codes);
  }
}

function classify(status: number, codes: number[]): CloudflareError {
  // A token Cloudflare doesn't know: 401, 400 with 6003/6111, or (seen live, S8) 403 with 9109 "Invalid access token" or 1000 "Invalid API Token".
  if (status === 401 || (status === 400 && (codes.includes(6003) || codes.includes(6111))) || (status === 403 && (codes.includes(9109) || codes.includes(1000)))) {
    return new CloudflareError("token", "Cloudflare didn't accept the token. It may have been copied only in part, deleted or expired. Make a new one from the link on this page.", codes, status);
  }
  // Cloudflare answers 403 (often with code 10000) both for a token from another account and for a missing permission.
  if (status === 403) return new CloudflareError("permission", "The token can't do this: it's from another Cloudflare account, or a permission is missing. Make a new one from the link on this page, in the account that runs 10x Wiki.", codes, status);
  if (status === 404) return new CloudflareError("not_found", "Cloudflare doesn't have that.", codes, status);
  if (status === 409) return new CloudflareError("conflict", "Cloudflare says that already exists.", codes, status);
  if (status >= 500 || status === 429) return new CloudflareError("unavailable", "Cloudflare is busy or having trouble. Try again in a minute.", codes, status);
  return new CloudflareError("bad_request", "Cloudflare refused the request.", codes, status);
}

/** One address segment: Cloudflare ids and Worker names only. */
function seg(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new CloudflareError("bad_request", "That isn't a Cloudflare id or Worker name.");
  return value;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function base64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += B64[a >> 2]! + B64[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    out += b === undefined ? "=" : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    out += c === undefined ? "=" : B64[c & 63]!;
  }
  return out;
}

/**
 * The documented manifest hash: the first 32 hex characters of SHA-256 over
 * the file's base64 text followed by its extension (no dot).
 */
export async function assetHash(f: AssetFile): Promise<string> {
  const name = f.path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1) : "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(base64(f.bytes) + ext));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
