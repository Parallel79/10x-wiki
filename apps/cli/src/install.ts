/**
 * `npx 10x-wiki install`: the steps in docs/AGENT-INSTALL.md section 1,
 * in order. Each step is checked against Cloudflare before it's done, so a
 * re-run skips what's already there. A human step prints plain words and
 * waits (polling Cloudflare), keeping the token in memory meanwhile.
 *
 * Secrets: the token arrives as a Secret (hidden prompt or the hand-off
 * page) and goes only into the API client. The Access client secret goes
 * from Cloudflare's create response into one secrets call. Neither is
 * printed, logged or written (D78).
 */
import {
  APP_NAME,
  CloudflareApi,
  CloudflareError,
  createSignIn,
  deploy,
  hasWorkersPaid,
  inspectSignIn,
  methodLines,
  pointToGoogle,
  isTenX,
  POLICY_NAME,
  SECRET_NAMES,
  storeSecrets,
  tokenTemplateLink,
  type Account,
  type InstallPlace,
  type ScriptSettings,
} from "@10x-wiki/adapter-cloudflare-api";
import { firstAdmin } from "@10x-wiki/core";
import type { Answers } from "./handoff";
import { mcpAnswers, setupState } from "./probe";
import type { Reporter } from "./report";
import { plain, Run, Stop, WaitingForPerson, type Deps } from "./run";
import { Secret } from "./secret";
import { loadState, newState, type InstallState } from "./state";
import { connect, deleteTokenNote, MONTHLY_COST, PLAN_UNKNOWN, tokenPage, WORKERS_PAID, ZERO_TRUST } from "./texts";

export interface InstallOptions {
  readonly name: string;
  readonly adminEmail?: string;
  readonly subdomain?: string;
  readonly account?: string;
  readonly noWait: boolean;
}

const SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export const kvBinding = (s: ScriptSettings | null): string | null => {
  const b = s?.bindings?.find((x) => x.name === "OAUTH_KV" && x.type === "kv_namespace");
  return typeof b?.["namespace_id"] === "string" ? (b["namespace_id"] as string) : null;
};

export function makeApi(deps: Deps, token: Answers[string] | undefined): CloudflareApi {
  if (!(token instanceof Secret)) throw new CloudflareError("token", "Paste the token from Cloudflare.");
  return new CloudflareApi(token.reveal(), { fetch: deps.fetch });
}

export async function install(deps: Deps, rep: Reporter, o: InstallOptions): Promise<number> {
  const name = o.name;
  if (o.subdomain && !SUBDOMAIN.test(o.subdomain)) throw new Stop("The workers.dev name can have lowercase letters, numbers and dashes only.");
  if (o.adminEmail) firstAdmin(o.adminEmail); // a bad address is refused before the person makes a token
  const state: InstallState = loadState(deps.home, name) ?? newState(name, new Date(deps.now()));
  const run = new Run(deps, rep, state, { noWait: o.noWait, persist: true });
  const release = deps.release;
  let last = deps.now();
  const timed = (step: string) => {
    const t = deps.now();
    state.timings.push({ step, ms: t - last });
    last = t;
    run.save();
  };
  const skip = (id: string, text: string) => rep.step(id, "skipped", text);
  const did = (id: string, text: string) => {
    rep.step(id, "done", text);
    timed(id);
  };

  rep.step("start", "start", `Installing 10x Wiki ${release.version} as "${name}"`);
  run.save();

  // ── The token, the cost and the first admin: from the person ────────
  let api!: CloudflareApi;
  let accounts: Account[] = [];
  let admin = o.adminEmail ?? state.adminEmail ?? "";
  const fields: import("./handoff").Field[] = [
    { kind: "token", name: "token", label: "Paste the Cloudflare token here", link: tokenTemplateLink("install"), linkLabel: "Make the token on Cloudflare" },
  ];
  if (!state.costAcceptedAt) fields.push({ kind: "check", name: "cost", label: "I understand 10x Wiki needs Cloudflare Workers Paid (US$5 a month), which I pay to Cloudflare myself." });
  if (!admin) fields.push({ kind: "email", name: "email", label: "Your email address: you'll sign in with it and be the first admin" });
  const answers = await run.collect(
    {
      title: `Install 10x Wiki (${name})`,
      intro: [
        "Your agent is installing 10x Wiki into your own Cloudflare account. It needs a Cloudflare token for that, made by you. The boxes are already ticked; the token is used by the installer on this computer, never kept, and never goes into the chat.",
        ...MONTHLY_COST,
      ],
      fields,
      submit: "Carry on with the install",
      validate: async (a) => {
        try {
          if (a["email"]) firstAdmin(String(a["email"]));
          api = makeApi(deps, a["token"]);
          accounts = await api.accounts();
          return accounts.length ? null : "That token can't see any Cloudflare account. Make it again from the button.";
        } catch (error) {
          return plain(error);
        }
      },
    },
    tokenPage,
  );
  if (!state.costAcceptedAt) state.costAcceptedAt = new Date(deps.now()).toISOString();
  admin = firstAdmin(admin || String(answers["email"] ?? ""));
  state.adminEmail = admin;
  did("token", "Cloudflare accepted the token");

  // ── The account ──────────────────────────────────────────────────────
  const wanted = o.account ?? state.accountId;
  let account = wanted ? accounts.find((a) => a.id === wanted) : accounts.length === 1 ? accounts[0] : undefined;
  if (wanted && !account) throw new Stop(`That token can't see the Cloudflare account ${wanted}. Make the token in that account.`);
  if (!account) {
    const pick = await run.collect(
      { title: "Which Cloudflare account?", intro: ["The token can see more than one Cloudflare account. Choose the one 10x Wiki goes in."], fields: [{ kind: "choice", name: "account", label: "Account", options: accounts.map((a) => ({ value: a.id, label: a.name })) }], submit: "Use this account" },
      (url) => ({ id: "account", title: "Choose the Cloudflare account", say: [`Open ${url} and choose the account for 10x Wiki.`], link: url }),
      "account",
    );
    account = accounts.find((a) => a.id === pick["account"]);
    if (!account) throw new Stop("No account was chosen.");
  }
  const acct = account.id;
  if (state.accountId && state.accountId !== acct) throw new Stop(`This install ("${name}") was started in another Cloudflare account. Use --name to install a second one.`);
  state.accountId = acct;
  state.accountName = account.name;
  did("account", `Using the Cloudflare account "${account.name}"`);

  // ── Zero Trust and Workers Paid: the person's, then checked here ────
  if (await api.accessOrganization(acct)) skip("zero_trust", "Zero Trust is on");
  else {
    await run.waitUntil(ZERO_TRUST, async () => !!(await api.accessOrganization(acct)));
    did("zero_trust", "Zero Trust is on");
  }
  const plan = async () =>
    api.subscriptions(acct).then(
      (s) => (hasWorkersPaid(s) ? "paid" : "free"),
      (error: unknown) => {
        if (error instanceof CloudflareError && (error.kind === "permission" || error.kind === "not_found")) return "unknown";
        throw error;
      },
    );
  const first = await plan();
  if (first === "paid") skip("workers_paid", "Workers Paid is on");
  else if (first === "free") {
    await run.waitUntil(WORKERS_PAID, async () => (await plan()) === "paid");
    did("workers_paid", "Workers Paid is on");
  } else {
    await run.collect(
      { title: "Confirm Workers Paid", intro: PLAN_UNKNOWN.say, fields: [{ kind: "check", name: "paid", label: "My Cloudflare account is on Workers Paid." }], submit: "Carry on" },
      (url) => ({ ...PLAN_UNKNOWN, say: [`Open ${url}.`, ...PLAN_UNKNOWN.say], link: url }),
      "plan_unknown",
    );
    did("workers_paid", "You confirmed Workers Paid");
  }

  // ── workers.dev name ─────────────────────────────────────────────────
  let sub = await api.workersSubdomain(acct);
  if (sub) skip("subdomain", `The account's workers.dev name is ${sub}`);
  else {
    sub = await claimSubdomain(api, acct, o.subdomain ?? `wiki-${deps.random()}`, !!o.subdomain);
    state.created.subdomain = sub;
    did("subdomain", `The account's workers.dev name is now ${sub}`);
  }
  state.subdomain = sub;
  const origin = `https://${name}.${sub}.workers.dev`;
  state.origin = origin;
  run.save();

  // ── The Worker, its KV, Durable Objects and Artifacts binding ───────
  const existing = await api.scriptSettings(acct, name);
  if (existing && !isTenX(existing)) throw new Stop(`This Cloudflare account already has a Worker called ${name}, and it isn't 10x Wiki. Nothing was changed. Choose another name with --name.`);
  if (existing && state.deployedVersion === release.version && kvBinding(existing)) {
    state.kvId = kvBinding(existing)!;
    skip("worker", `10x Wiki ${release.version} is deployed`);
  } else {
    const kvTitle = `${name}-oauth-kv`;
    const kvBefore = kvBinding(existing) ?? (await api.kvNamespaces(acct)).find((n) => n.title === kvTitle)?.id ?? null;
    rep.step("worker", "start", existing ? `Updating the Worker to 10x Wiki ${release.version}` : `Deploying 10x Wiki ${release.version}`);
    await deploy(api, release, { accountId: acct, script: name, installerUrl: "" }, (s) => rep.step("worker", "done", s));
    const after = await api.scriptSettings(acct, name);
    const kvId = kvBinding(after);
    if (!kvId) throw new Stop("Cloudflare took the Worker but didn't bind its KV. Run the same command again.");
    if (!existing) state.created.worker = true;
    if (!kvBefore) state.created.kv = kvId;
    state.kvId = kvId;
    state.deployedVersion = release.version;
    did("worker", `10x Wiki ${release.version} is deployed at ${origin}`);
  }
  await until(deps, () => mcpAnswers(deps.fetch, origin).then((p) => p.ok), "The Worker didn't answer within 90 seconds. Cloudflare can be slow right after a first deploy: run the same command again in a minute.");
  did("live", "The Worker answers");

  // ── Sign-in: One-time PIN, the policy, the Access app, the secrets ──
  const place: InstallPlace = { accountId: acct, script: name, subdomain: sub, origin };
  const names = await api.secretNames(acct, name);
  let signInOk = SECRET_NAMES.every((n) => names.includes(n)) && !!state.clientId;
  if (signInOk) {
    const findings = await inspectSignIn(api, place, state.clientId!);
    signInOk = findings.every((f) => f.ok || f.id === "instant");
  }
  if (signInOk) skip("sign_in", "Sign-in (Cloudflare Access) is set up");
  else {
    const idpsBefore = await api.identityProviders(acct);
    const policiesBefore = await api.accessPolicies(acct);
    const settings = await createSignIn(api, place, (s) => rep.step("sign_in", "done", s));
    run.secrets.push(new Secret(settings.clientSecret));
    await storeSecrets(api, place, settings, null, (s) => rep.step("sign_in", "done", s));
    state.clientId = settings.clientId;
    state.issuer = settings.issuer;
    const appId = (await api.accessApps(acct)).find((a) => a.saas_app?.client_id === settings.clientId)?.id;
    if (appId) state.appId = appId;
    state.created.app = true;
    const otp = (await api.identityProviders(acct)).find((i) => i.type === "onetimepin");
    if (otp && !idpsBefore.some((i) => i.id === otp.id)) state.created.otp = otp.id;
    const policy = (await api.accessPolicies(acct)).find((p) => p.name === POLICY_NAME);
    if (policy && !policiesBefore.some((p) => p.id === policy.id)) state.created.policy = policy.id;
    const again = settings.methods.replaced || names.includes("ACCESS_ISSUER");
    const guide = pointToGoogle(settings.methods) ? ` How: ${origin}/docs/install/sign-in-with-google` : "";
    did("sign_in", again ? `Sign-in is set up again. ${methodLines(settings.methods).join(" ")}${guide}` : "Sign-in is set up: Cloudflare Access emails people a code");
  }
  if (names.includes("INSTALL_ADMINS")) skip("first_admin", "The first admin is set");
  else {
    await api.putSecret(acct, name, "INSTALL_ADMINS", admin);
    did("first_admin", `${admin} will be the first admin`);
  }
  await until(deps, async () => (await setupState(deps.fetch, origin)) === "done", "Sign-in was set up, but the Worker doesn't show it yet. Run the same command again in a minute.");
  did("sign_in_live", "Sign-in answers");
  state.finishedAt ??= new Date(deps.now()).toISOString();
  run.save();

  // ── The summary, then the person connects Claude ────────────────────
  const connector = `${origin}/mcp`;
  rep.summary({
    name,
    workerUrl: origin,
    connectorUrl: connector,
    created: createdList(state),
    kept: keptList(state),
    monthlyCost: MONTHLY_COST,
    minutes: Math.round((deps.now() - Date.parse(state.startedAt)) / 6000) / 10,
    humanSteps: state.humanSteps.length + (state.connectedAt || state.humanSteps.some((h) => h.id === "connect") ? 0 : 1),
    next: [`Connect Claude: ${connector} (steps below)`, "Ask Claude: \"Use 10x Wiki whoami\"", deleteTokenNote(), `Check it any time: npx 10x-wiki doctor --name ${name}`],
    uninstall: `npx 10x-wiki uninstall --name ${name} (download a copy of everything first: ${origin}/admin/download)`,
  });

  const signedIn = async () => (await api.kvKeyNames(acct, state.kvId!, "grant:", 10)).length > 0;
  if (state.connectedAt || (await signedIn())) {
    state.connectedAt ??= new Date(deps.now()).toISOString();
    run.save();
    skip("connect", "Someone has signed in: the connection works");
    return 0;
  }
  const step = connect(connector, admin);
  if (o.noWait) {
    rep.human(step, false);
    return 0;
  }
  try {
    await run.waitUntil(step, signedIn);
    state.connectedAt = new Date(deps.now()).toISOString();
    did("connect", "You signed in: the connection works. Ask Claude \"Use 10x Wiki whoami\" to see it.");
  } catch (error) {
    if (!(error instanceof WaitingForPerson)) throw error;
    state.waiting = null;
    run.save();
    rep.note(`No sign-in seen yet. Once you've connected, run: npx 10x-wiki doctor --name ${name}`);
  }
  return 0;
}

/** Waits up to liveMs for something the deploy should make true. */
async function until(deps: Deps, check: () => Promise<boolean>, failure: string): Promise<void> {
  const deadline = deps.now() + (deps.liveMs ?? 90_000);
  for (;;) {
    if (await check()) return;
    if (deps.now() >= deadline) throw new Stop(failure);
    await deps.sleep(3000);
  }
}

async function claimSubdomain(api: CloudflareApi, acct: string, wanted: string, chosen: boolean): Promise<string> {
  try {
    await api.setWorkersSubdomain(acct, wanted);
    return wanted;
  } catch (error) {
    if (error instanceof CloudflareError && error.kind === "conflict") {
      throw new Stop(chosen ? `The workers.dev name "${wanted}" is taken. Choose another with --subdomain.` : "Cloudflare couldn't give the account a workers.dev name. Choose one with --subdomain (for example your company's name).");
    }
    throw error;
  }
}

function createdList(s: InstallState): string[] {
  const out: string[] = [];
  if (s.created.subdomain) out.push(`workers.dev name for the account: ${s.created.subdomain}.workers.dev`);
  if (s.created.worker) out.push(`Worker "${s.name}", with its 4 Durable Objects (member list, change index, locks, search) and its Artifacts storage "${s.name}" (one repo per bundle, made as bundles are)`);
  if (s.created.kv) out.push(`KV namespace "${s.name}-oauth-kv" (sign-in sessions), id ${s.created.kv}`);
  if (s.created.app) out.push(`Cloudflare Access app "${APP_NAME} (${new URL(s.origin ?? "https://x").hostname})", client ID ${s.clientId}`);
  if (s.created.otp) out.push("Access login method: One-time PIN (emailed code)");
  if (s.created.policy) out.push(`Access policy "${POLICY_NAME}"`);
  out.push("Worker secrets: ACCESS_ISSUER, ACCESS_CLIENT_ID, ACCESS_CLIENT_SECRET, INSTALL_ADMINS (values never shown)");
  return out;
}

function keptList(s: InstallState): string[] {
  const out: string[] = [];
  if (!s.created.subdomain && s.subdomain) out.push(`workers.dev name ${s.subdomain}`);
  if (!s.created.otp) out.push("Access login method One-time PIN");
  if (!s.created.policy) out.push(`Access policy "${POLICY_NAME}"`);
  out.push("Zero Trust organization and Workers Paid plan (yours)");
  return out;
}
