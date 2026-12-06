/**
 * An in-memory Cloudflare API for tests: the endpoints in api.ts, with the
 * response envelopes and permission checks the API reference documents.
 * Each token has its own account list and permission keys (the template
 * keys in templates.ts). Not used by any deployed code.
 */
import { API_BASE, type AccessApp, type AccessPolicy, type IdentityProvider, type Subscription } from "./api";

type Perm = string; // "<key>:read" or "<key>:edit"

interface FakeScript {
  settings: { bindings: Record<string, unknown>[]; compatibility_date?: string };
  secrets: Map<string, string>;
  workersDev: boolean;
  metadata: Record<string, unknown> | null;
  modules: string[];
  assets: Map<string, string>;
}

interface FakeAccount {
  id: string;
  name: string;
  subdomain: string | null;
  subscriptions: Subscription[];
  org: { name: string; auth_domain: string } | null;
  idps: IdentityProvider[];
  policies: AccessPolicy[];
  apps: (AccessApp & { saas_app?: AccessApp["saas_app"] & { client_secret?: string } })[];
  scripts: Map<string, FakeScript>;
  kv: { id: string; title: string }[];
}

export class FakeCloudflare {
  readonly accounts = new Map<string, FakeAccount>();
  readonly tokens = new Map<string, { accounts: string[]; perms: Set<Perm> }>();
  /** Every call: method and path (no query, no token), for assertions. */
  readonly calls: string[] = [];
  private failures: { match: RegExp; status: number; code: number }[] = [];
  private seq = 0;
  private uploadSessions = new Map<string, { account: string; script: string; need: Set<string> }>();
  readonly assetStore = new Map<string, string>();

  addAccount(id: string, o: Partial<Pick<FakeAccount, "name" | "subdomain" | "subscriptions" | "org">> = {}): FakeAccount {
    const a: FakeAccount = {
      id,
      name: o.name ?? `Account ${id}`,
      subdomain: o.subdomain === undefined ? null : o.subdomain,
      subscriptions: o.subscriptions ?? [],
      org: o.org === undefined ? null : o.org,
      idps: [],
      policies: [],
      apps: [],
      scripts: new Map(),
      kv: [],
    };
    this.accounts.set(id, a);
    return a;
  }

  addScript(account: string, name: string, bindings: Record<string, unknown>[] = []): FakeScript {
    const s: FakeScript = { settings: { bindings }, secrets: new Map(), workersDev: true, metadata: null, modules: [], assets: new Map() };
    this.accounts.get(account)!.scripts.set(name, s);
    return s;
  }

  addToken(token: string, accounts: string[], perms: Perm[]): void {
    this.tokens.set(token, { accounts, perms: new Set(perms) });
  }

  /** The next call whose "METHOD path" matches fails with this HTTP status. */
  failNext(match: RegExp, status: number, code = 0): void {
    this.failures.push({ match, status, code });
  }

  readonly fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input);
    if (!input.startsWith(API_BASE)) return new Response("not the API", { status: 404 });
    const method = (init.method ?? "GET").toUpperCase();
    const path = url.pathname.slice(new URL(API_BASE).pathname.length);
    const line = `${method} ${path}`;
    this.calls.push(line);
    const fail = this.failures.findIndex((f) => f.match.test(line));
    if (fail >= 0) {
      const f = this.failures.splice(fail, 1)[0]!;
      return err(f.status, f.code || f.status * 10, "injected failure");
    }
    const auth = new Headers(init.headers).get("authorization") ?? "";
    const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    // The asset upload takes the session's token, not an API token.
    if (method === "POST" && path.endsWith("/workers/assets/upload")) return this.assetUpload(bearer, init.body);
    const token = this.tokens.get(bearer);
    if (!token) return err(403, 9109, "Invalid access token"); // what the real API answers (checked live, S8)
    const json = async () => (typeof init.body === "string" ? JSON.parse(init.body) : {});
    const page = (list: unknown[]) => ok(list, { page: 1, per_page: 50, total_pages: 1, count: list.length, total_count: list.length });

    if (method === "GET" && path === "/accounts") return page(token.accounts.map((id) => ({ id, name: this.accounts.get(id)!.name })));
    const m = /^\/accounts\/([^/]+)(\/.*)$/.exec(path);
    if (!m) return err(404, 7003, "No route");
    const account = this.accounts.get(m[1]!);
    if (!account || !token.accounts.includes(account.id)) return err(403, 10001, "Unauthorized to access requested resource");
    const rest = m[2]!;
    const need = (key: string, level: "read" | "edit") => token.perms.has(`${key}:edit`) || (level === "read" && token.perms.has(`${key}:read`));
    const deny = () => err(403, 10000 + 1, "Unauthorized to access requested resource");

    // Workers
    if (rest === "/workers/subdomain") {
      if (method === "GET") {
        if (!need("workers_scripts", "read")) return deny();
        return account.subdomain ? ok({ subdomain: account.subdomain }) : err(404, 10007, "workers.dev subdomain not found");
      }
      if (method === "PUT") {
        if (!need("workers_scripts", "edit")) return deny();
        const wanted = (await json()).subdomain as string;
        if ([...this.accounts.values()].some((a) => a !== account && a.subdomain === wanted)) return err(409, 10050, "subdomain unavailable");
        account.subdomain = wanted;
        return ok({ subdomain: account.subdomain });
      }
    }
    let s = /^\/workers\/scripts\/([^/]+)(\/.*)?$/.exec(rest);
    if (s) {
      const name = s[1]!;
      const sub = s[2] ?? "";
      const script = account.scripts.get(name);
      if (sub === "/settings" && method === "GET") {
        if (!need("workers_scripts", "read")) return deny();
        return script ? ok(script.settings) : err(404, 10007, "This Worker does not exist on your account.");
      }
      if (sub === "/secrets") {
        if (!script) return err(404, 10007, "This Worker does not exist on your account.");
        if (method === "PUT") {
          if (!need("workers_scripts", "edit")) return deny();
          const b = await json();
          if (b.type !== "secret_text" || typeof b.name !== "string" || typeof b.text !== "string") return err(400, 10021, "Invalid secret");
          script.secrets.set(b.name, b.text);
          return ok({ name: b.name, type: "secret_text" });
        }
        if (method === "GET") {
          if (!need("workers_scripts", "read")) return deny();
          return ok([...script.secrets.keys()].map((n) => ({ name: n, type: "secret_text" })));
        }
      }
      if (sub === "/subdomain" && method === "POST") {
        if (!need("workers_scripts", "edit")) return deny();
        if (!script) return err(404, 10007, "This Worker does not exist on your account.");
        const b = await json();
        script.workersDev = b.enabled === true;
        return ok({ enabled: script.workersDev, previews_enabled: b.previews_enabled === true });
      }
      if (sub === "/assets-upload-session" && method === "POST") {
        if (!need("workers_scripts", "edit")) return deny();
        const manifest = (await json()).manifest as Record<string, { hash: string; size: number }>;
        const missing = [...new Set(Object.values(manifest).map((e) => e.hash))].filter((h) => !this.assetStore.has(h));
        const jwt = `upload-${++this.seq}`;
        this.uploadSessions.set(jwt, { account: account.id, script: name, need: new Set(missing) });
        return ok({ jwt: missing.length ? jwt : `done-${jwt}`, buckets: missing.length ? [missing] : [] });
      }
      if (sub === "" && method === "PUT") {
        if (!need("workers_scripts", "edit")) return deny();
        const form = init.body as FormData;
        const metadata = JSON.parse(String(form.get("metadata"))) as Record<string, unknown>;
        const assets = metadata["assets"] as { jwt?: string } | undefined;
        if (assets && !/^done-upload-\d+$/.test(assets.jwt ?? "")) return err(400, 10202, "Invalid assets completion token");
        const main = metadata["main_module"];
        if (typeof main !== "string" || !(form.get(main) instanceof File)) return err(400, 10021, "No such module");
        const bindings = (metadata["bindings"] as Record<string, unknown>[]) ?? [];
        for (const b of bindings) {
          if (b["type"] === "kv_namespace" && !account.kv.some((k) => k.id === b["namespace_id"])) return err(400, 10041, "KV namespace not found");
        }
        const target = script ?? this.addScript(account.id, name);
        const kept = (metadata["keep_bindings"] as string[] | undefined)?.includes("secret_text") ? target.secrets : new Map<string, string>();
        target.secrets = kept;
        target.metadata = metadata;
        target.settings = { bindings: bindings.map((b) => ({ ...b })), compatibility_date: String(metadata["compatibility_date"] ?? "") };
        target.modules = [...form.keys()].filter((k) => k !== "metadata");
        return ok({ id: name, etag: `v${++this.seq}` });
      }
    }
    if (rest === "/subscriptions" && method === "GET") return need("billing", "read") ? ok(account.subscriptions) : deny();

    // KV
    if (rest === "/storage/kv/namespaces") {
      if (method === "GET") return need("workers_kv_storage", "read") ? page(account.kv) : deny();
      if (method === "POST") {
        if (!need("workers_kv_storage", "edit")) return deny();
        const ns = { id: `kv${++this.seq}`, title: (await json()).title };
        account.kv.push(ns);
        return ok(ns);
      }
    }

    // Access
    if (rest === "/access/organizations" && method === "GET") {
      if (!need("access_acct", "read")) return deny();
      return account.org ? ok(account.org) : err(404, 12130, "access.api.error.not_found");
    }
    if (rest === "/access/identity_providers") {
      if (!need("access_acct", method === "GET" ? "read" : "edit")) return deny();
      if (!account.org) return err(400, 12130, "access.api.error.no_organization");
      if (method === "GET") return page(account.idps);
      const b = await json();
      if (b.type !== "onetimepin") return err(400, 12000, "unsupported in fake");
      const idp = { id: `idp${++this.seq}`, name: b.name, type: b.type };
      account.idps.push(idp);
      return ok(idp);
    }
    if (rest === "/access/policies") {
      if (!need("access", method === "GET" ? "read" : "edit")) return deny();
      if (method === "GET") return page(account.policies);
      const b = await json();
      const p = { id: `pol${++this.seq}`, name: b.name, decision: b.decision, include: b.include };
      account.policies.push(p);
      return ok(p);
    }
    if (rest === "/access/apps") {
      if (!need("access", method === "GET" ? "read" : "edit")) return deny();
      if (!account.org) return err(400, 12130, "access.api.error.no_organization");
      if (method === "GET") return page(account.apps.map(({ saas_app, ...a }) => ({ ...a, saas_app: saas_app ? { ...saas_app, client_secret: undefined } : undefined })));
      const b = await json();
      const n = ++this.seq;
      const app = { ...b, id: `app${n}`, saas_app: { ...b.saas_app, client_id: `client${n}abc`, client_secret: `secret${n}xyz` } };
      account.apps.push(app);
      return ok(app);
    }
    s = /^\/access\/apps\/([^/]+)$/.exec(rest);
    if (s && method === "DELETE") {
      if (!need("access", "edit")) return deny();
      const i = account.apps.findIndex((a) => a.id === s![1]);
      if (i < 0) return err(404, 12130, "not found");
      account.apps.splice(i, 1);
      return ok({ id: s[1] });
    }
    return err(404, 7003, `No route for ${line}`);
  };

  /** The app as Cloudflare holds it, by client id (for tests that break it on purpose). */
  app(account: string, clientId: string): FakeAccount["apps"][number] | undefined {
    return this.accounts.get(account)!.apps.find((a) => a.saas_app?.client_id === clientId);
  }

  private async assetUpload(bearer: string, body: BodyInit | null | undefined): Promise<Response> {
    const session = this.uploadSessions.get(bearer);
    if (!session) return err(401, 10000, "Authentication error");
    const form = body as FormData;
    for (const [hash, value] of form.entries()) {
      if (!session.need.has(hash)) return err(400, 10202, "Unexpected file");
      this.assetStore.set(hash, typeof value === "string" ? value : await (value as File).text());
      session.need.delete(hash);
    }
    return ok(session.need.size === 0 ? { jwt: `done-${bearer}` } : {});
  }
}

function ok(result: unknown, result_info?: unknown): Response {
  return Response.json({ success: true, errors: [], messages: [], result, ...(result_info ? { result_info } : {}) });
}

function err(status: number, code: number, message: string): Response {
  return Response.json({ success: false, errors: [{ code, message }], messages: [], result: null }, { status });
}
