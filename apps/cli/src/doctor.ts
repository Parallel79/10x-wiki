/**
 * `npx 10x-wiki doctor`: is this install working, and what's next? Safe to
 * run any time: it changes nothing. Without a token it checks this
 * computer and what anyone can see of the install. With --deep it asks for
 * a read-only "check" token and also looks at the account and the sign-in
 * app (INSTALL-NOTES A3/A4, via inspectSignIn).
 *
 * --json prints one object: { green, version, install, checks, next }.
 * `next` says what to do next and who does it (the agent, or the person).
 */
import { API_BASE, CloudflareError, hasWorkersPaid, inspectSignIn, isTenX, SECRET_NAMES, tokenTemplateLink, type CloudflareApi } from "@10x-wiki/adapter-cloudflare-api";
import { issuerAnswers, mcpAnswers, oauthMetadata, setupState } from "./probe";
import type { Reporter } from "./report";
import { makeApi, kvBinding } from "./install";
import { plain, Run, type Deps } from "./run";
import { loadState, newState, type InstallState } from "./state";
import { connect } from "./texts";

export type CheckStatus = "ok" | "warn" | "fail" | "skip";
export type Who = "agent" | "person";

export interface Check {
  readonly id: string;
  readonly title: string;
  readonly status: CheckStatus;
  readonly detail: string;
  readonly fix?: readonly string[];
  readonly who?: Who;
}

export interface DoctorReport {
  readonly green: boolean;
  readonly version: string;
  readonly install: { readonly name: string; readonly url: string | null; readonly connectorUrl: string | null; readonly accountId: string | null } | null;
  readonly checks: readonly Check[];
  readonly next: { readonly id: string; readonly who: Who; readonly say: readonly string[] } | null;
}

export interface DoctorOptions {
  readonly name: string;
  readonly url?: string;
  readonly deep: boolean;
}

const RERUN = (name: string) => [`Run: npx 10x-wiki install --name ${name}`, "It redoes only what's missing or broken."];

export async function doctor(deps: Deps, rep: Reporter, o: DoctorOptions): Promise<DoctorReport> {
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);
  const state = loadState(deps.home, o.name);
  const origin = normaliseUrl(o.url) ?? state?.origin ?? null;

  // ── This computer ────────────────────────────────────────────────────
  const major = Number(/^v?(\d+)/.exec(deps.nodeVersion)?.[1] ?? 0);
  add(major >= 20 ? { id: "node", title: "Node.js", status: "ok", detail: `Node ${deps.nodeVersion}.` } : { id: "node", title: "Node.js", status: "fail", detail: `Node ${deps.nodeVersion} is too old.`, fix: ["Install Node.js 20 or later from https://nodejs.org, then run this again."], who: "person" });
  const reach = await deps.fetch(`${API_BASE}/`).then(
    () => true,
    () => false,
  );
  add(reach ? { id: "network", title: "Reaching Cloudflare", status: "ok", detail: "This computer reaches Cloudflare's API." } : { id: "network", title: "Reaching Cloudflare", status: "fail", detail: "This computer can't reach api.cloudflare.com.", fix: ["Check the internet connection, VPN or proxy, then run this again."], who: "person" });

  // ── The install, from outside ────────────────────────────────────────
  if (!state && !origin) {
    add({ id: "install", title: "Install", status: "fail", detail: `There's no install called "${o.name}" on this computer yet.`, fix: [`Run: npx 10x-wiki install --name ${o.name}`], who: "agent" });
  } else {
    const w = state?.waiting;
    if (w && w.pid !== undefined && !deps.alive(w.pid)) {
      // The process that was waiting has stopped: its page is gone too.
      add({ id: "waiting", title: "Install stopped", status: "warn", detail: `The install stopped while waiting for: ${w.title}.`, fix: RERUN(o.name), who: "agent" });
    } else if (w) {
      add({ id: "waiting", title: "Waiting for you", status: "warn", detail: `The install is waiting for you: ${w.title}.`, fix: w.say, who: "person" });
    }
    if (!origin) {
      add({ id: "worker", title: "Worker", status: "fail", detail: "The install stopped before the Worker was deployed.", fix: RERUN(o.name), who: "agent" });
    } else {
      const mcp = await mcpAnswers(deps.fetch, origin);
      add({ id: "worker", title: "Worker", status: mcp.ok ? "ok" : "fail", detail: mcp.ok ? `${origin} answers.` : mcp.detail, ...(mcp.ok ? {} : { fix: RERUN(o.name), who: "agent" as const }) });
      const meta = await oauthMetadata(deps.fetch, origin);
      add({ id: "oauth", title: "Sign-in discovery", status: meta.ok ? "ok" : "fail", detail: meta.detail, ...(meta.ok ? {} : { fix: RERUN(o.name), who: "agent" as const }) });
      const setup = await setupState(deps.fetch, origin);
      add(
        setup === "done"
          ? { id: "sign_in", title: "Sign-in settings", status: "ok", detail: "Sign-in is set up." }
          : setup === "needed"
            ? { id: "sign_in", title: "Sign-in settings", status: "fail", detail: "Sign-in isn't set up yet.", fix: RERUN(o.name), who: "agent" }
            : { id: "sign_in", title: "Sign-in settings", status: "warn", detail: "Couldn't tell whether sign-in is set up.", fix: [`Open ${origin}/setup in a browser: it says.`], who: "person" },
      );
      if (state?.issuer) {
        const p = await issuerAnswers(deps.fetch, state.issuer);
        add({ id: "provider", title: "Sign-in provider", status: p.ok ? "ok" : "fail", detail: p.detail, ...(p.ok ? {} : { fix: RERUN(o.name), who: "agent" as const }) });
      } else add({ id: "provider", title: "Sign-in provider", status: "skip", detail: "Not known on this computer (the install wasn't made from here)." });
    }
  }

  // ── The account and the sign-in app (read-only token) ───────────────
  if (o.deep && state?.accountId && origin) await deep(deps, rep, o, state, origin, add);
  else if (o.deep) add({ id: "deep", title: "Deeper check", status: "skip", detail: "Needs an install made from this computer." });

  // ── The connection ───────────────────────────────────────────────────
  const connector = origin ? `${origin}/mcp` : null;
  if (!checks.some((c) => c.id === "connection")) {
    add(
      state?.connectedAt
        ? { id: "connection", title: "Connection", status: "ok", detail: `Someone signed in through it (${state.connectedAt.slice(0, 10)}).` }
        : { id: "connection", title: "Connection", status: "skip", detail: "No sign-in seen from here yet.", ...(connector ? { fix: connect(connector, state?.adminEmail).say, who: "person" as const } : {}) },
    );
  }

  const green = checks.every((c) => c.status === "ok" || c.status === "skip");
  const problem = checks.find((c) => c.status === "fail") ?? checks.find((c) => c.status === "warn");
  const waiting = checks.find((c) => c.id === "waiting");
  const pending = checks.find((c) => c.id === "connection" && c.status === "skip" && c.fix);
  const pick = waiting ?? problem ?? pending;
  return {
    green,
    version: deps.release.version,
    install: state || origin ? { name: o.name, url: origin, connectorUrl: connector, accountId: state?.accountId ?? null } : null,
    checks,
    next: pick?.fix ? { id: pick.id, who: pick.who ?? "agent", say: pick.fix } : null,
  };
}

async function deep(deps: Deps, rep: Reporter, o: DoctorOptions, state: InstallState, origin: string, add: (c: Check) => void): Promise<void> {
  const run = new Run(deps, rep, newState(o.name, new Date(deps.now())), { noWait: false, persist: false });
  let api!: CloudflareApi;
  try {
    await run.collect(
      {
        title: "Check 10x Wiki (read only)",
        intro: ["A read-only Cloudflare token lets the doctor look at your account and the sign-in app. It can't change anything, and it isn't kept."],
        fields: [{ kind: "token", name: "token", label: "Paste the read-only token here", link: tokenTemplateLink("check"), linkLabel: "Make the read-only token on Cloudflare" }],
        submit: "Check",
        validate: async (a) => {
          try {
            api = makeApi(deps, a["token"]);
            await api.accounts();
            return null;
          } catch (error) {
            return plain(error);
          }
        },
      },
      (url) => ({ id: "token", title: "Make a read-only token for the check", say: [`Open ${url} on this computer and follow it. Don't paste the token into the chat.`], link: url }),
    );
  } catch (error) {
    add({ id: "deep", title: "Deeper check", status: "skip", detail: error instanceof Error ? error.message : "No token." });
    return;
  }
  const acct = state.accountId!;
  const guard = async (id: string, title: string, f: () => Promise<Check>) => {
    try {
      add(await f());
    } catch (error) {
      add({ id, title, status: "skip", detail: error instanceof CloudflareError && error.kind === "permission" ? "The token can't read this." : plain(error) });
    }
  };
  await guard("zero_trust", "Zero Trust", async () => ((await api.accessOrganization(acct)) ? { id: "zero_trust", title: "Zero Trust", status: "ok", detail: "Zero Trust is on." } : { id: "zero_trust", title: "Zero Trust", status: "fail", detail: "Zero Trust is off in this account.", fix: RERUN(o.name), who: "agent" }));
  await guard("workers_paid", "Workers Paid", async () => (hasWorkersPaid(await api.subscriptions(acct)) ? { id: "workers_paid", title: "Workers Paid", status: "ok", detail: "Workers Paid is on." } : { id: "workers_paid", title: "Workers Paid", status: "warn", detail: "Workers Paid wasn't found on this account. 10x Wiki's storage needs it.", fix: RERUN(o.name), who: "agent" }));
  let settings: Awaited<ReturnType<CloudflareApi["scriptSettings"]>> = null;
  await guard("worker_cf", "Worker in Cloudflare", async () => {
    settings = await api.scriptSettings(acct, o.name);
    return isTenX(settings) ? { id: "worker_cf", title: "Worker in Cloudflare", status: "ok", detail: `Cloudflare has the 10x Wiki Worker "${o.name}" with its bindings.` } : { id: "worker_cf", title: "Worker in Cloudflare", status: "fail", detail: `Cloudflare has no 10x Wiki Worker called "${o.name}".`, fix: RERUN(o.name), who: "agent" };
  });
  await guard("secrets", "Worker secrets", async () => {
    const names = await api.secretNames(acct, o.name);
    const missing = [...SECRET_NAMES, "INSTALL_ADMINS"].filter((n) => !names.includes(n));
    return missing.length ? { id: "secrets", title: "Worker secrets", status: "fail", detail: `Missing: ${missing.join(", ")}.`, fix: RERUN(o.name), who: "agent" } : { id: "secrets", title: "Worker secrets", status: "ok", detail: "All four are set (values not shown)." };
  });
  if (state.clientId && state.subdomain) {
    await guard("access_app", "Sign-in app", async () => {
      const findings = await inspectSignIn(api, { accountId: acct, script: o.name, subdomain: state.subdomain!, origin }, state.clientId!);
      const bad = findings.filter((f) => !f.ok);
      if (!bad.length) return { id: "access_app", title: "Sign-in app", status: "ok", detail: "The Access app is set up as it should be." };
      const onlyOptional = bad.every((f) => f.id === "instant");
      return { id: "access_app", title: "Sign-in app", status: onlyOptional ? "warn" : "fail", detail: bad.map((f) => f.detail).join(" "), fix: RERUN(o.name), who: "agent" };
    });
  }
  // The connection, if this token may list KV key names (the check token
  // can't: then what the install saw stands).
  const kv = state.kvId ?? kvBinding(settings);
  if (kv && !state.connectedAt) {
    const grants = await api.kvKeyNames(acct, kv, "grant:", 10).catch(() => null);
    if (grants?.length) add({ id: "connection", title: "Connection", status: "ok", detail: "Someone has signed in through it." });
  }
}

function normaliseUrl(input: string | undefined): string | null {
  if (!input) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    return u.origin;
  } catch {
    return null;
  }
}

/** Plain text for a person. */
export function printReport(rep: Reporter, r: DoctorReport): void {
  const mark: Record<CheckStatus, string> = { ok: "✓", warn: "!", fail: "✗", skip: "·" };
  rep.note(r.install?.url ? `10x Wiki "${r.install.name}" at ${r.install.url}` : `10x Wiki "${r.install?.name ?? "?"}"`);
  for (const c of r.checks) rep.note(`${mark[c.status]} ${c.title}: ${c.detail}`);
  rep.note("");
  rep.note(r.green ? "All green." : "Not green yet.");
  if (r.next) {
    rep.note(`Next (${r.next.who === "person" ? "for you" : "for the installer"}):`);
    for (const l of r.next.say) rep.note(`  ${l}`);
  }
}
