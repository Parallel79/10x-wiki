/**
 * A world for the CLI's tests: the fake Cloudflare API (FakeCloudflare),
 * a fake of what a deployed Worker and Cloudflare Access answer in public,
 * a fake person answering the hand-off page, and a clock that only moves
 * when the CLI sleeps. Everything the CLI writes is captured, so a test
 * can search all of it for a secret.
 */
import { mkdtempSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { API_BASE, FakeCloudflare, tokenGrants, type Release } from "@10x-wiki/adapter-cloudflare-api";
import type { Answers, HandoffSpec, HandoffSession } from "./handoff";
import { Reporter } from "./report";
import type { Deps, Prompter } from "./run";
import { Secret } from "./secret";
import { stateDir } from "./state";

export const TOKEN = "t0kenINSTALL_" + "x".repeat(30);
export const CHECK_TOKEN = "t0kenCHECK_" + "c".repeat(30);
export const REMOVE_TOKEN = "t0kenREMOVE_" + "r".repeat(30);
export const NO_ARTIFACTS_TOKEN = "t0kenNOART_" + "n".repeat(30);

export const release: Release = {
  version: "0.2.0",
  mainModule: "index.js",
  modules: [{ name: "index.js", content: "export default {}", type: "application/javascript+module" }],
  assets: [{ path: "/assets/app.css", bytes: new TextEncoder().encode("body{}"), contentType: "text/css" }],
  compatibilityDate: "2026-12-04",
  compatibilityFlags: ["nodejs_compat"],
  exports: { MemberRegistry: { type: "durable-object", storage: "sqlite" } },
  durableObjects: [{ name: "MEMBERS", class_name: "MemberRegistry" }],
};

/** What the person types on the page (or the prompt), one entry per time they're asked. */
export type Reply = Record<string, string>;

export interface WorldOptions {
  /** The account starts with Zero Trust on (default true). */
  org?: boolean;
  /** The account starts on Workers Paid (default true). */
  paid?: boolean;
  /** The account already has a workers.dev name (default "acme"). */
  subdomain?: string | null;
  /** More accounts the token can see. */
  extraAccounts?: number;
  /** Install token permissions (default: the install template). */
  perms?: string[];
  /** Replies the person gives, in order. */
  replies?: Reply[];
  /** A terminal the person types into, instead of the page: what they type, in order. */
  typed?: string[];
  env?: Record<string, string>;
  /** Things the person does while the CLI waits, by the number of the poll. */
  onPoll?: (n: number, w: World) => void;
}

export interface World {
  cf: FakeCloudflare;
  deps: Deps;
  out: string[];
  err: string[];
  pages: HandoffSpec[];
  replies: Reply[];
  /** The questions the terminal asked. */
  prompted: string[];
  /** The install process has stopped (for doctor's view of an abandoned wait). */
  stopped: boolean;
  polls: number;
  home: string;
  rep(json?: boolean): Reporter;
  /** Every byte the CLI wrote: output, the state folder, and every page it served. */
  everything(): string;
  /** Mutating Cloudflare calls (anything but GET). */
  writes(): string[];
}

export function world(o: WorldOptions = {}): World {
  const cf = new FakeCloudflare();
  const subdomain = o.subdomain === undefined ? "acme" : o.subdomain;
  cf.addAccount("acct1", {
    name: "Acme",
    subdomain,
    org: o.org === false ? null : { name: "acme", auth_domain: "acme.cloudflareaccess.com" },
    subscriptions: o.paid === false ? [{ rate_plan: { id: "free", public_name: "Workers Free" } }] : [{ rate_plan: { id: "workers_paid", public_name: "Workers Paid" } }],
  });
  const accounts = ["acct1"];
  for (let i = 0; i < (o.extraAccounts ?? 0); i++) {
    cf.addAccount(`acct${i + 2}`, { name: `Other ${i + 2}`, subdomain: `other${i + 2}` });
    accounts.push(`acct${i + 2}`);
  }
  cf.addToken(TOKEN, accounts, o.perms ?? tokenGrants("install"));
  cf.addToken(CHECK_TOKEN, accounts, tokenGrants("check"));
  cf.addToken(REMOVE_TOKEN, accounts, tokenGrants("uninstall"));
  cf.addToken(NO_ARTIFACTS_TOKEN, accounts, tokenGrants("uninstall").filter((p) => !p.startsWith("artifacts")));

  const home = mkdtempSync(join(tmpdir(), "10x-cli-"));
  const out: string[] = [];
  const err: string[] = [];
  const pages: HandoffSpec[] = [];
  const served: string[] = [];
  let clock = Date.parse("2026-12-06T10:00:00Z");

  const w: World = {
    cf,
    out,
    err,
    pages,
    replies: [...(o.replies ?? [])],
    prompted: [],
    stopped: false,
    polls: 0,
    home,
    deps: undefined as unknown as Deps,
    rep: (json = false) => new Reporter(w.deps.io, json),
    everything: () => {
      const files = existsSync(stateDir(home)) ? readdirSync(stateDir(home)).map((f) => readFileSync(join(stateDir(home), f), "utf8")) : [];
      return [...out, ...err, ...files, ...served].join("\n");
    },
    writes: () => cf.calls.filter((c) => !c.startsWith("GET ")),
  };

  /** The fake person: answers a page from the next reply, retrying while validate refuses. */
  const answer = async (spec: HandoffSpec): Promise<Answers> => {
    for (;;) {
      const reply = w.replies.shift();
      if (!reply) throw new Error(`The test person had no reply for: ${spec.title}`);
      const got: Answers = {};
      for (const f of spec.fields) {
        const v = reply[f.name];
        if (v === undefined) throw new Error(`The test person didn't fill ${f.name} on ${spec.title}`);
        got[f.name] = f.kind === "token" ? new Secret(v) : v;
      }
      const problem = spec.validate ? await spec.validate(got) : null;
      served.push(problem ?? "accepted");
      if (!problem) return got;
    }
  };

  const typed = [...(o.typed ?? [])];
  const prompted: string[] = [];
  const next = (q: string) => {
    prompted.push(q);
    const v = typed.shift();
    if (v === undefined) throw new Error(`The test person had nothing to type for: ${q}`);
    return Promise.resolve(v);
  };
  const prompter: Prompter | null = o.typed ? { hidden: next, line: next } : null;
  w.prompted = prompted;

  w.deps = {
    io: { out: (l) => out.push(l), err: (l) => err.push(l) },
    prompter,
    fetch: (url, init) => route(cf, String(url), init),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      w.polls++;
      o.onPoll?.(w.polls, w);
    },
    env: o.env ?? {},
    home,
    release,
    handoff: async (spec): Promise<HandoffSession> => {
      pages.push(spec);
      return { url: "http://127.0.0.1:41999/0123456789abcdef0123456789abcdef", answers: answer(spec), close: () => {} };
    },
    nodeVersion: "v24.11.1",
    random: () => "k3f9q2",
    pid: 4242,
    alive: (pid) => pid === 4242 && !w.stopped,
    pollMs: 5000,
    waitMs: 30 * 60_000,
    liveMs: 90_000,
  };
  return w;
}

/** The fake internet: Cloudflare's API, a deployed Worker's public answers, Access's discovery. */
async function route(cf: FakeCloudflare, url: string, init?: RequestInit): Promise<Response> {
  if (url.startsWith(API_BASE)) return cf.fetch(url, init);
  const u = new URL(url);
  const worker = /^([a-z0-9-]+)\.([a-z0-9-]+)\.workers\.dev$/.exec(u.hostname);
  if (worker) {
    const [, script, sub] = worker;
    const account = [...cf.accounts.values()].find((a) => a.subdomain === sub);
    const s = account?.scripts.get(script!);
    if (!s || !s.workersDev) return new Response("There is nothing here yet", { status: 404 });
    if (u.pathname === "/mcp") return new Response("", { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="${u.origin}/.well-known/oauth-protected-resource/mcp", scope="wiki"` } });
    if (u.pathname === "/.well-known/oauth-authorization-server") return Response.json({ issuer: u.origin });
    if (u.pathname === "/setup") {
      const done = ["ACCESS_ISSUER", "ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET"].every((k) => s.secrets.has(k));
      return new Response("<html>", { headers: { "x-10x-wiki-setup": done ? "done" : "needed" } });
    }
    return new Response("not found", { status: 404 });
  }
  const access = /^\/cdn-cgi\/access\/sso\/oidc\/([^/]+)\/\.well-known\/openid-configuration$/.exec(u.pathname);
  if (u.hostname.endsWith(".cloudflareaccess.com") && access) {
    const known = [...cf.accounts.values()].some((a) => a.apps.some((x) => x.saas_app?.client_id === access[1]));
    return known ? Response.json({ issuer: `${u.origin}/cdn-cgi/access/sso/oidc/${access[1]}` }) : Response.json({ error: "Application is not an OIDC application" }, { status: 404 });
  }
  return new Response("offline", { status: 599 });
}

/** The fake account's Worker, KV and Access objects. */
export const acct = (w: World) => w.cf.accounts.get("acct1")!;
