/**
 * What setup, the doctor and the installer do with the Cloudflare API (S8).
 * Replaces the hand steps in docs/INSTALL-NOTES.md: A2 to A6 (sign-in),
 * S1 to S4 (secrets), and W1 and W3 (deploy).
 */
import { CloudflareError, type AccessOrganization, type AccessApp, type AssetFile, type CloudflareApi, type IdentityProvider, type ScriptModule, type ScriptSettings, type Subscription } from "./api";

export const APP_NAME = "10x Wiki";
export const POLICY_NAME = "10x Wiki: anyone proves their email";
export const SECRET_NAMES = ["ACCESS_ISSUER", "ACCESS_CLIENT_ID", "ACCESS_CLIENT_SECRET"] as const;

/** Where an install runs: its account, Worker name and address. */
export interface InstallPlace {
  readonly accountId: string;
  readonly script: string;
  readonly subdomain: string;
  readonly origin: string;
}

/** <script>.<subdomain>.workers.dev, or null for any other address. */
export function parseWorkersHost(host: string): { script: string; subdomain: string } | null {
  const m = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.workers\.dev$/.exec(host.toLowerCase());
  return m ? { script: m[1]!, subdomain: m[2]! } : null;
}

/**
 * Finds the account that runs the Worker at `origin`, with this token. If
 * the token can't see it, the token is from another account (or lacks a
 * permission): that is how setup knows the person owns this install.
 */
export async function locate(api: CloudflareApi, origin: string): Promise<InstallPlace | null> {
  const url = new URL(origin);
  const parsed = parseWorkersHost(url.hostname);
  if (!parsed) throw new CloudflareError("bad_request", "Set up 10x Wiki from its workers.dev address (…workers.dev), then add any other address later.");
  for (const account of await api.accounts()) {
    const sub = await api.workersSubdomain(account.id).catch(() => null);
    if (sub !== parsed.subdomain) continue;
    if (await api.scriptSettings(account.id, parsed.script)) return { accountId: account.id, script: parsed.script, subdomain: sub, origin: url.origin };
  }
  return null;
}

// ── Before setup: the plan and Zero Trust ───────────────────────────────

export type PlanCheck = "paid" | "free" | "unknown";

export interface Prerequisites {
  readonly plan: PlanCheck;
  /** Null until the account has signed up for Zero Trust (the Free plan is enough). */
  readonly zeroTrust: AccessOrganization | null;
}

/**
 * Workers Paid, from the account's subscriptions. The API reference
 * doesn't say how Workers Paid is named there; the dashboard calls it
 * "Workers Paid", so that name, or a plan id with both words, counts
 * (D64, needs Shahed's approval).
 */
export function hasWorkersPaid(subs: readonly Subscription[]): boolean {
  return subs.some((s) => {
    const words = `${s.rate_plan?.id ?? ""} ${s.rate_plan?.public_name ?? ""}`.toLowerCase();
    const live = !s.state || !/cancel|expired|failed/i.test(s.state);
    return live && /workers/.test(words) && /paid/.test(words);
  });
}

export async function prerequisites(api: CloudflareApi, accountId: string): Promise<Prerequisites> {
  const [plan, zeroTrust] = await Promise.all([
    api
      .subscriptions(accountId)
      .then((subs): PlanCheck => (hasWorkersPaid(subs) ? "paid" : "free"))
      .catch((error: unknown): PlanCheck => {
        if (error instanceof CloudflareError && (error.kind === "permission" || error.kind === "not_found")) return "unknown";
        throw error;
      }),
    api.accessOrganization(accountId),
  ]);
  return { plan, zeroTrust };
}

// ── Sign-in: Access for SaaS (OIDC) with One-time PIN ───────────────────

export interface SignInSettings {
  readonly issuer: string;
  readonly clientId: string;
  /** Handed to the Worker as a secret, then dropped. */
  readonly clientSecret: string;
  readonly team: string;
  readonly methods: SignInMethods;
}

/** How people can sign in now, and what the app this one replaced had. */
export interface SignInMethods {
  /** The emailed code is always on; Google when an admin turned it on before. */
  readonly google: boolean;
  /** Names of the old app's other login methods, which weren't carried over. */
  readonly dropped: readonly string[];
  /** The old app allowed a login method that is no longer on the account. */
  readonly gone: boolean;
  /** The old app accepted every login method on the account. */
  readonly acceptedEvery: boolean;
  /** There was an old app to read. */
  readonly replaced: boolean;
}

/** After a repair: Google may have been in use and isn't on now, so say how to turn it on. */
export const pointToGoogle = (m: SignInMethods): boolean => !m.google && (m.dropped.length > 0 || m.gone || m.acceptedEvery || !m.replaced);

/** A repair's result in whole sentences, for the page and the command line. */
export function methodLines(m: SignInMethods): string[] {
  const out = [`People sign in with the emailed code (One-time PIN)${m.google ? " or Google" : ""}.`];
  if (m.dropped.length) out.push(`These login methods were taken off, because 10x Wiki doesn't use them: ${m.dropped.join(", ")}.`);
  if (m.gone) out.push("A login method that no longer exists was taken off.");
  if (!m.google && m.acceptedEvery) out.push("The old sign-in app accepted every login method on the account. If people used Google to sign in, it has to be turned on again.");
  if (!m.replaced) out.push("There was no old sign-in app to read. If people used Google to sign in, it has to be turned on again.");
  return out;
}

/** Steps done, in plain words, for the page. */
export type Progress = (step: string) => void;

/**
 * Creates the One-time PIN login method (if missing), the policy (if
 * missing) and the app, exactly as INSTALL-NOTES A2 to A5 describe, and
 * returns the issuer, client id and client secret. An earlier 10x Wiki app
 * for this address is replaced: its secret can't be read back (A6).
 *
 * If the earlier app offered Google, so does the new one (PAR-93); no other
 * method is carried over. The new app is made before the old one is
 * deleted, so a failure in between doesn't lose that setting.
 */
export async function createSignIn(api: CloudflareApi, place: InstallPlace, progress: Progress = () => {}): Promise<SignInSettings> {
  const org = await api.accessOrganization(place.accountId);
  if (!org) throw new CloudflareError("not_found", "This Cloudflare account hasn't turned on Zero Trust yet. Turn it on (the Zero Trust step on this page), then try again.");

  const idps = await api.identityProviders(place.accountId);
  const otp = idps.find((i) => i.type === "onetimepin") ?? (await api.createOneTimePin(place.accountId));
  progress("One-time PIN login is on");

  const policies = await api.accessPolicies(place.accountId);
  const policy = policies.find((p) => p.name === POLICY_NAME) ?? (await api.createAllowEveryonePolicy(place.accountId, POLICY_NAME));
  progress("The sign-in policy is ready");

  const callback = `${place.origin}/callback`;
  const name = `${APP_NAME} (${new URL(place.origin).hostname})`;
  const olds = (await api.accessApps(place.accountId)).filter((a) => isOurs(a, name, callback));
  const had = new Set(olds.flatMap((a) => a.allowed_idps ?? []));
  const google = idps.filter((i) => i.type === "google" && had.has(i.id)).map((i) => i.id);
  const methods: SignInMethods = {
    google: google.length > 0,
    dropped: idps.filter((i) => had.has(i.id) && i.type !== "onetimepin" && i.type !== "google").map((i) => i.name),
    gone: [...had].some((id) => id !== otp.id && !idps.some((i) => i.id === id)),
    acceptedEvery: olds.some((a) => !a.allowed_idps?.length),
    replaced: olds.length > 0,
  };
  const app = await api.createAccessApp(place.accountId, {
    name,
    type: "saas",
    app_launcher_visible: false,
    allowed_idps: [otp.id, ...google],
    // Straight to the code when it's the only method; with Google on, people choose.
    auto_redirect_to_identity: !methods.google,
    policies: [{ id: policy.id, precedence: 1 }],
    saas_app: {
      auth_type: "oidc",
      redirect_uris: [callback],
      scopes: ["openid", "email"],
      grant_types: ["authorization_code_with_pkce"],
      allow_pkce_without_client_secret: false,
      access_token_lifetime: "5m",
    },
  });
  const clientId = app.saas_app?.client_id;
  const clientSecret = app.saas_app?.client_secret;
  if (!clientId || !clientSecret) throw new CloudflareError("bad_request", "Cloudflare made the sign-in app but didn't give its client secret. Run setup again.");
  for (const old of olds) await api.deleteAccessApp(place.accountId, old.id);
  progress("The 10x Wiki sign-in app is made");
  return { issuer: `https://${org.auth_domain}/cdn-cgi/access/sso/oidc/${clientId}`, clientId, clientSecret, team: org.auth_domain, methods };
}

function isOurs(app: AccessApp, name: string, callback: string): boolean {
  if (app.type !== "saas" || !app.name.startsWith(APP_NAME)) return false;
  return app.name === name || (app.saas_app?.redirect_uris ?? []).includes(callback);
}

/** Hands the sign-in settings (and, on first setup, the first admin) to the Worker as secrets. */
export async function storeSecrets(api: CloudflareApi, place: InstallPlace, s: SignInSettings, firstAdmin: string | null, progress: Progress = () => {}): Promise<void> {
  await api.putSecret(place.accountId, place.script, "ACCESS_ISSUER", s.issuer);
  await api.putSecret(place.accountId, place.script, "ACCESS_CLIENT_ID", s.clientId);
  await api.putSecret(place.accountId, place.script, "ACCESS_CLIENT_SECRET", s.clientSecret);
  if (firstAdmin) await api.putSecret(place.accountId, place.script, "INSTALL_ADMINS", firstAdmin);
  progress("The settings are stored in the Worker");
}

// ── The doctor's look at the Access app ─────────────────────────────────

export interface Finding {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: string;
  readonly fix: string | null;
}

/**
 * The login methods a sign-in app allows. The emailed code must be there,
 * Google may be, and nothing else. Google means Cloudflare's plain "Google"
 * type: its "Google Workspace" type can also read people's groups.
 */
function sortMethods(allowed: readonly string[], idps: readonly IdentityProvider[]): { google: boolean; onlyCode: boolean; fault: string | null } {
  if (!allowed.length) return { google: false, onlyCode: false, fault: "Every login method on the account is offered, not only the emailed code." };
  const found = allowed.map((id) => idps.find((i) => i.id === id));
  const code = found.some((i) => i?.type === "onetimepin");
  const google = found.some((i) => i?.type === "google");
  const others = found.filter((i) => i?.type !== "onetimepin" && i?.type !== "google");
  const faults: string[] = [];
  if (!code) faults.push("The emailed code (One-time PIN) isn't offered, so guests can't sign in, and a broken Google setup would lock everyone out.");
  if (others.length) faults.push(`A login method other than the emailed code and Google is offered: ${others.map((i) => i?.name ?? "one that no longer exists").join(", ")}.`);
  if (others.some((i) => i?.type === "google-apps")) faults.push("Cloudflare's \"Google Workspace\" login method asks for more than 10x Wiki needs: use \"Google\" instead.");
  return { google, onlyCode: code && !google && !others.length, fault: faults.join(" ") || null };
}

const REPAIR = "Choose Repair sign-in on the setup page: it makes the sign-in app again, exactly as it should be.";

/** Compares the Access app behind this install with INSTALL-NOTES A3 and A4. */
export async function inspectSignIn(api: CloudflareApi, place: InstallPlace, clientId: string): Promise<Finding[]> {
  const apps = await api.accessApps(place.accountId);
  const app = apps.find((a) => a.saas_app?.client_id === clientId);
  if (!app) return [{ id: "app", ok: false, detail: "Cloudflare has no sign-in app with this 10x Wiki's client ID. It may have been deleted.", fix: REPAIR }];
  const s = app.saas_app ?? {};
  const callback = `${place.origin}/callback`;
  const idps = await api.identityProviders(place.accountId);
  const methods = sortMethods(app.allowed_idps ?? [], idps);
  const scopes = [...(s.scopes ?? [])].sort();
  const out: Finding[] = [];
  const add = (id: string, ok: boolean, good: string, bad: string, fix: string = REPAIR) => out.push({ id, ok, detail: ok ? good : bad, fix: ok ? null : fix });
  add("redirect", (s.redirect_uris ?? []).includes(callback), `The return address is ${callback}.`, `The return address isn't ${callback}, so sign-in fails at the last step. It is: ${(s.redirect_uris ?? []).join(", ") || "none"}.`);
  add("scopes", scopes.join(" ") === "email openid", "It asks for the email address only (openid, email).", `It asks for ${scopes.join(", ") || "nothing"}; it should ask for openid and email only.`);
  add("pkce", (s.grant_types ?? []).includes("authorization_code_with_pkce"), "PKCE is on.", "PKCE is off. Sign-in needs it.");
  add("secret", s.allow_pkce_without_client_secret !== true, "The client secret is required.", "\"Allow PKCE without client secret\" is on, so anyone could act as this 10x Wiki at sign-in.");
  add("methods", methods.fault === null, methods.google ? "The emailed code (One-time PIN) and Google are offered." : "Only the emailed code (One-time PIN) is offered.", methods.fault ?? "");
  // Cloudflare advises going straight to a method only when it is the only one.
  if (methods.onlyCode) add("instant", app.auto_redirect_to_identity === true, "People go straight to the email code.", "People see a \"choose a login method\" screen first.", "Optional. Repair sign-in turns on going straight to the email code.");
  else add("instant", true, "Checked only when the emailed code is the only login method.", "");
  return out;
}

// ── The installer: deploy or update the Worker ──────────────────────────

/** One release of the app, as the installer carries it (built by scripts/build-installer.mjs). */
export interface Release {
  readonly version: string;
  readonly mainModule: string;
  readonly modules: readonly ScriptModule[];
  readonly assets: readonly AssetFile[];
  readonly compatibilityDate: string;
  readonly compatibilityFlags: readonly string[];
  /** wrangler.jsonc's `exports`: the Durable Object classes, SQLite. */
  readonly exports: Record<string, unknown>;
  readonly durableObjects: readonly { readonly name: string; readonly class_name: string }[];
  readonly assetConfig?: Record<string, unknown>;
  readonly observability?: Record<string, unknown>;
}

export interface DeployOptions {
  readonly accountId: string;
  readonly script: string;
  /**
   * This installer's address, so the install can offer updates (D63).
   * Empty for an install made by the CLI before an installer address is
   * decided (D62): the install then says to update with the CLI.
   */
  readonly installerUrl: string;
}

/**
 * Uploads the release as the Worker `script`, with every binding the app
 * needs, and puts it on workers.dev. On an update the Worker's secrets are
 * kept (keep_bindings), and so are its KV namespace and storage.
 */
export async function deploy(api: CloudflareApi, release: Release, o: DeployOptions, progress: Progress = () => {}): Promise<void> {
  const existing = await api.scriptSettings(o.accountId, o.script);
  const kvBinding = existing?.bindings?.find((b) => b.name === "OAUTH_KV" && b.type === "kv_namespace");
  let kvId = typeof kvBinding?.["namespace_id"] === "string" ? (kvBinding["namespace_id"] as string) : null;
  if (!kvId) {
    const title = `${o.script}-oauth-kv`;
    kvId = (await api.kvNamespaces(o.accountId)).find((n) => n.title === title)?.id ?? (await api.createKvNamespace(o.accountId, title)).id;
  }
  progress("Storage for sign-in sessions is ready");
  const jwt = await api.uploadAssets(o.accountId, o.script, release.assets);
  progress("The app's look (stylesheet, fonts, icons) is uploaded");
  const metadata = {
    main_module: release.mainModule,
    compatibility_date: release.compatibilityDate,
    compatibility_flags: release.compatibilityFlags,
    bindings: [
      { name: "OAUTH_KV", type: "kv_namespace", namespace_id: kvId },
      ...release.durableObjects.map((d) => ({ name: d.name, type: "durable_object_namespace", class_name: d.class_name })),
      { name: "ARTIFACTS", type: "artifacts", namespace: o.script },
      ...(o.installerUrl ? [{ name: "INSTALLER_URL", type: "plain_text", text: o.installerUrl }] : []),
    ],
    exports: release.exports,
    keep_bindings: ["secret_text"],
    assets: { jwt, ...(release.assetConfig ? { config: release.assetConfig } : {}) },
    ...(release.observability ? { observability: release.observability } : {}),
  };
  await api.uploadScript(o.accountId, o.script, metadata, release.modules);
  progress(`10x Wiki ${release.version} is uploaded`);
  await api.enableWorkersDev(o.accountId, o.script);
  progress("It has its workers.dev address");
}

// ── The installer's two jobs: a fresh install, and an update ────────────

/** A step done and how long it took, for the page and for timing the install. */
export interface TimedStep {
  readonly step: string;
  readonly ms: number;
}

export interface InstallInput {
  /** The Worker's name, which is also the first part of its address. */
  readonly script: string;
  /** The first install admin, already checked by core's firstAdmin. */
  readonly firstAdmin: string;
  /** This installer's address, given to the install for updates. */
  readonly installerUrl: string;
  /** Which account, when the token can see more than one. */
  readonly accountId?: string | null;
  /** The person says they have Workers Paid, though the check didn't find it. */
  readonly workersPaidConfirmed?: boolean;
}

export type InstallOutcome =
  | { readonly kind: "choose_account"; readonly accounts: readonly { readonly id: string; readonly name: string }[] }
  | { readonly kind: "need"; readonly need: "zero_trust" | "workers_paid" }
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "done"; readonly origin: string; readonly steps: readonly TimedStep[]; readonly planUnknown: boolean };

const SCRIPT_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function timer(now: () => number) {
  const steps: TimedStep[] = [];
  let last = now();
  return {
    steps,
    progress: ((step: string) => {
      const t = now();
      steps.push({ step, ms: t - last });
      last = t;
    }) as Progress,
  };
}

/** Is this Worker a 10x Wiki? (It binds the member registry.) */
export const isTenX = (s: ScriptSettings | null) => !!s?.bindings?.some((b) => b.name === "MEMBERS" && b.type === "durable_object_namespace");

/**
 * A fresh install: checks the account (Zero Trust, Workers Paid), makes
 * sure it has a workers.dev address, deploys the release, then sets up
 * sign-in and the first admin, as one run with the same token.
 */
export async function installFresh(api: CloudflareApi, release: Release, input: InstallInput, now: () => number = Date.now): Promise<InstallOutcome> {
  const script = input.script.trim().toLowerCase();
  if (!SCRIPT_NAME.test(script)) return { kind: "refused", message: "The name can have lowercase letters, numbers and dashes, and can't start or end with a dash." };
  const accounts = await api.accounts();
  const account = input.accountId ? accounts.find((a) => a.id === input.accountId) : accounts.length === 1 ? accounts[0] : undefined;
  if (!account) {
    if (accounts.length === 0) return { kind: "refused", message: "That token can't see any Cloudflare account. Make it again from the link on this page." };
    return { kind: "choose_account", accounts: accounts.map((a) => ({ id: a.id, name: a.name })) };
  }
  const t = timer(now);
  const pre = await prerequisites(api, account.id);
  if (!pre.zeroTrust) return { kind: "need", need: "zero_trust" };
  if (pre.plan === "free" && !input.workersPaidConfirmed) return { kind: "need", need: "workers_paid" };
  const existing = await api.scriptSettings(account.id, script);
  if (existing) {
    return {
      kind: "refused",
      message: isTenX(existing)
        ? `There's already a 10x Wiki called ${script} in this account. To bring it up to date, use Update instead.`
        : `This account already has a Worker called ${script}. Choose another name.`,
    };
  }
  t.progress("The account has what 10x Wiki needs");
  const subdomain = (await api.workersSubdomain(account.id)) ?? (await claimSubdomain(api, account.id, account.name));
  t.progress(`The account's workers.dev address is ${subdomain}.workers.dev`);
  await deploy(api, release, { accountId: account.id, script, installerUrl: input.installerUrl }, t.progress);
  const place: InstallPlace = { accountId: account.id, script, subdomain, origin: `https://${script}.${subdomain}.workers.dev` };
  const settings = await createSignIn(api, place, t.progress);
  await storeSecrets(api, place, settings, input.firstAdmin, t.progress);
  return { kind: "done", origin: place.origin, steps: t.steps, planUnknown: pre.plan === "unknown" };
}

/** A new account has no workers.dev address yet: make one from the account's name. */
async function claimSubdomain(api: CloudflareApi, accountId: string, accountName: string): Promise<string> {
  const base = accountName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "wiki";
  for (const name of [base, `${base}-${rand4()}`, `${base}-${rand4()}`]) {
    try {
      await api.setWorkersSubdomain(accountId, name);
      return name;
    } catch (error) {
      if (!(error instanceof CloudflareError) || (error.kind !== "conflict" && error.kind !== "bad_request")) throw error;
    }
  }
  throw new CloudflareError("conflict", "Cloudflare couldn't give this account a workers.dev address. Open Workers & Pages in Cloudflare once (it makes one), then try again.");
}

const rand4 = () => Math.random().toString(36).slice(2, 6).padEnd(4, "0");

export type UpdateOutcome =
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "done"; readonly origin: string; readonly version: string; readonly steps: readonly TimedStep[] };

/**
 * Brings the 10x Wiki at `site` up to `release`. Only that Worker's code
 * and look change: its secrets, KV and storage stay (deploy keeps them).
 */
export async function updateInstall(api: CloudflareApi, release: Release, site: string, installerUrl: string, now: () => number = Date.now): Promise<UpdateOutcome> {
  const place = await locate(api, site);
  if (!place) return { kind: "refused", message: "That token can't see this 10x Wiki in Cloudflare. Make the token in the account that runs it, from the link on this page." };
  if (!isTenX(await api.scriptSettings(place.accountId, place.script))) return { kind: "refused", message: "That address isn't a 10x Wiki, so nothing was changed." };
  const t = timer(now);
  await deploy(api, release, { accountId: place.accountId, script: place.script, installerUrl }, t.progress);
  return { kind: "done", origin: place.origin, version: release.version, steps: t.steps };
}
