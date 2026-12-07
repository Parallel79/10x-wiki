/**
 * `npx 10x-wiki uninstall`: removes what install made, after a person
 * confirms (they type the install's name) and says they have a backup.
 * Needs its own token, with Artifacts Edit for the bundle repos (D80).
 *
 * Before deleting anything it reads each thing it will delete, so a
 * missing permission stops it with nothing deleted. Then: the bundle
 * repos first (the permission most likely missing), the Access app, the
 * Worker with its Durable Objects, the KV namespace, the Artifacts
 * namespace, and the policy and One-time PIN method only if this install
 * made them and nothing else uses them. Anything already gone counts as
 * done, so running it again finishes a removal that stopped half way.
 */
import { APP_NAME, CloudflareError, isTenX, tokenTemplateLink, TOKENS_PAGE, WORKERS_PLANS_PAGE, type AccessApp, type CloudflareApi } from "@10x-wiki/adapter-cloudflare-api";
import { kvBinding, makeApi } from "./install";
import type { Reporter } from "./report";
import { plain, Run, Stop, type Deps } from "./run";
import { loadState, newState, removeState } from "./state";

export interface UninstallOptions {
  readonly name: string;
}

export async function uninstall(deps: Deps, rep: Reporter, o: UninstallOptions): Promise<number> {
  const name = o.name;
  const saved = loadState(deps.home, name);
  const state = saved ?? newState(name, new Date(deps.now()));
  const run = new Run(deps, rep, state, { noWait: false, persist: !!saved });
  const backup = state.origin ? `${state.origin}/admin/download` : "your 10x Wiki → Admin → Download";

  const warning = [
    `This deletes the 10x Wiki "${name}" and everything in it: every bundle, page, source, its history and the member list. It can't be undone.`,
    `Download a copy of everything first: open ${backup} and press "Download everything" (install admins only).`,
  ];
  const plan = [
    `the bundles' storage (Artifacts repos in "${name}")`,
    "its sign-in app in Cloudflare Access",
    `the Worker "${name}" and its Durable Objects`,
    `the sign-in sessions store (KV "${name}-oauth-kv")`,
    ...(state.created.policy ? ["the Access policy this install made, if nothing else uses it"] : []),
    ...(state.created.otp ? ["the One-time PIN login method this install made, if nothing else uses it"] : []),
  ];
  rep.note(warning.join("\n"));

  let api!: CloudflareApi;
  await run.collect(
    {
      title: `Remove 10x Wiki (${name})`,
      intro: [...warning, `It deletes: ${plan.join("; ")}.`, "It leaves your Cloudflare account, Zero Trust, Workers Paid and the account's workers.dev name."],
      fields: [
        { kind: "token", name: "token", label: "Paste the uninstall token here", link: tokenTemplateLink("uninstall"), linkLabel: "Make the uninstall token on Cloudflare" },
        { kind: "check", name: "backup", label: "I have downloaded a copy of everything (Download everything), or I don't need one." },
        { kind: "typed", name: "confirm", label: `To confirm, type the name: ${name}`, mustEqual: name },
      ],
      submit: "Delete it",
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
    (url) => ({ id: "uninstall_confirm", title: "Confirm removing 10x Wiki", say: [`Open ${url} on this computer. It asks for an uninstall token and for you to type "${name}" to confirm. Don't paste the token into the chat.`], link: url }),
    "uninstall_confirm",
  );

  // ── Find it, and check every permission before deleting anything ────
  const acct = state.accountId ?? (await findAccount(api, name));
  if (!acct) throw new Stop(`This token can't see a 10x Wiki called "${name}" in any Cloudflare account. Nothing was deleted.`);
  const read = async <T>(what: string, f: () => Promise<T>): Promise<T> => {
    try {
      return await f();
    } catch (error) {
      if (error instanceof CloudflareError && error.kind === "permission") throw new Stop(`The token can't read ${what}, so nothing was deleted. Make the token again from the link and check that box is ticked.`);
      throw error;
    }
  };
  const settings = await read("Workers (Workers Scripts → Edit)", () => api.scriptSettings(acct, name));
  if (settings && !isTenX(settings)) throw new Stop(`The Worker "${name}" isn't a 10x Wiki, so nothing was deleted.`);
  const apps = await read("Access apps (Access: Apps and Policies → Edit)", () => api.accessApps(acct));
  const kvs = await read("KV (Workers KV Storage → Edit)", () => api.kvNamespaces(acct));
  const repos = await read('Artifacts. On the token form, tick "Artifacts → Edit" by hand', () => api.artifactRepos(acct, name));

  const deleted: string[] = [];
  const del = async (what: string, f: () => Promise<void>) => {
    try {
      await f();
    } catch (error) {
      if (error instanceof CloudflareError && error.kind === "permission") throw new Stop(`The token can't delete ${what}. Some things may already be deleted: make the token again from the link (check each box) and run the same command again to finish.`);
      throw error;
    }
    deleted.push(what);
    rep.step("delete", "done", `Deleted ${what}`);
  };

  if (repos.length) await del(`${repos.length} bundle repo${repos.length === 1 ? "" : "s"} (Artifacts)`, async () => {
    for (const r of repos) await api.deleteArtifactRepo(acct, name, r.name);
  });
  const callback = state.origin ? `${state.origin}/callback` : null;
  const ours = apps.filter((a) => a.id === state.appId || (!!state.clientId && a.saas_app?.client_id === state.clientId) || isOurs(a, name, callback));
  for (const a of ours) await del(`the Access app "${a.name}"`, () => api.deleteAccessApp(acct, a.id));
  if (settings) await del(`the Worker "${name}" and its Durable Objects`, () => api.deleteScript(acct, name));
  const kvId = state.kvId ?? kvBinding(settings) ?? kvs.find((k) => k.title === `${name}-oauth-kv`)?.id;
  if (kvId && kvs.some((k) => k.id === kvId)) await del(`the KV namespace "${name}-oauth-kv"`, () => api.deleteKvNamespace(acct, kvId));
  try {
    await api.deleteArtifactNamespace(acct, name);
  } catch (error) {
    if (!(error instanceof CloudflareError && error.kind === "conflict")) throw error;
    rep.note(`Cloudflare still lists repos in "${name}" (deletes take a moment). Run the same command again in a minute to remove the empty storage.`);
  }

  const left = await api.accessApps(acct);
  if (state.created.policy && !left.some((a) => (a.policies ?? []).some((p) => p.id === state.created.policy))) {
    await del(`the Access policy this install made`, () => api.deleteAccessPolicy(acct, state.created.policy!));
  }
  if (state.created.otp && !left.some((a) => !a.allowed_idps?.length || a.allowed_idps.includes(state.created.otp!))) {
    await del("the One-time PIN login method this install made", () => api.deleteIdentityProvider(acct, state.created.otp!));
  }
  removeState(deps.home, name);

  rep.note("");
  rep.note(deleted.length ? `Removed 10x Wiki "${name}".` : `Nothing called "${name}" was left to delete.`);
  rep.note(`Left as it was: your Cloudflare account, Zero Trust, the workers.dev name, and Workers Paid. If nothing else in the account needs Workers Paid, you can go back to Free at ${WORKERS_PLANS_PAGE}.`);
  rep.note(`Delete the uninstall token now: ${TOKENS_PAGE}`);
  return 0;
}

async function findAccount(api: CloudflareApi, name: string): Promise<string | null> {
  for (const a of await api.accounts()) {
    const s = await api.scriptSettings(a.id, name).catch(() => null);
    if (isTenX(s)) return a.id;
  }
  return null;
}

/** Our app for this install: a SaaS app named "10x Wiki (<host>)" or with our callback. */
function isOurs(app: AccessApp, name: string, callback: string | null): boolean {
  if (app.type !== "saas" || !app.name.startsWith(APP_NAME)) return false;
  return (!!callback && (app.saas_app?.redirect_uris ?? []).includes(callback)) || (!!callback && app.name === `${APP_NAME} (${new URL(callback).hostname})`) || app.name.startsWith(`${APP_NAME} (${name}.`);
}
