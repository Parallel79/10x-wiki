/**
 * Links that open Cloudflare's "Create token" form with the permissions
 * already ticked (an account-owned token template, D63). The person still
 * chooses the account and presses Create; we never see the token until
 * they paste it, and we never keep it.
 */
type Grant = { key: string; type: "read" | "edit" };

const SIGN_IN: Grant[] = [
  { key: "access", type: "edit" }, // Access: apps and policies
  { key: "access_acct", type: "edit" }, // Access: organizations and identity providers
  { key: "workers_scripts", type: "edit" }, // find this Worker, set its secrets
  { key: "account_settings", type: "read" },
  { key: "billing", type: "read" }, // the Workers Paid check
];

export type TokenKind = "setup" | "install" | "check" | "uninstall";

const TOKENS: Record<TokenKind, { name: string; grants: Grant[] }> = {
  /** The setup page in an install: sign-in and secrets. */
  setup: { name: "10x Wiki setup (delete after use)", grants: SIGN_IN },
  /** The installer: deploy or update the Worker, then sign-in. */
  install: { name: "10x Wiki install (delete after use)", grants: [...SIGN_IN, { key: "workers_kv_storage", type: "edit" }] },
  /** The doctor's look at the Access app: read only. */
  check: {
    name: "10x Wiki health check (read only, delete after use)",
    grants: [
      { key: "access", type: "read" },
      { key: "access_acct", type: "read" },
      { key: "workers_scripts", type: "read" },
      { key: "account_settings", type: "read" },
      { key: "billing", type: "read" },
    ],
  },
  /**
   * Removing an install (the CLI's uninstall, D78): delete the Worker, its
   * KV, its sign-in app and its bundle repos. Cloudflare's template page
   * lists no key for Artifacts; "artifacts" is our best guess, and an
   * unknown key is dropped silently, so the CLI checks the permission
   * before deleting anything and names the box to tick if it's missing.
   */
  uninstall: {
    name: "10x Wiki uninstall (delete after use)",
    grants: [
      { key: "access", type: "edit" },
      { key: "access_acct", type: "edit" },
      { key: "workers_scripts", type: "edit" },
      { key: "workers_kv_storage", type: "edit" },
      { key: "account_settings", type: "read" },
      { key: "artifacts", type: "edit" },
    ],
  },
};

/** The permissions a kind of token asks for, as "<key>:<type>". */
export function tokenGrants(kind: TokenKind): string[] {
  return TOKENS[kind].grants.map((g) => `${g.key}:${g.type}`);
}

export function tokenTemplateLink(kind: TokenKind): string {
  const t = TOKENS[kind];
  return `https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=${encodeURIComponent(JSON.stringify(t.grants))}&name=${encodeURIComponent(t.name)}`;
}

/** Where the person deletes the token afterwards. */
export const TOKENS_PAGE = "https://dash.cloudflare.com/?to=/:account/api-tokens";
/** Where the person signs up for Zero Trust (the Free plan is enough). */
export const ZERO_TRUST_PAGE = "https://one.dash.cloudflare.com/";
/** Where the person moves to Workers Paid. */
export const WORKERS_PLANS_PAGE = "https://dash.cloudflare.com/?to=/:account/workers/plans";
