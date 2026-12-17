/**
 * What every handler gets, and the lookups they share. Nothing here decides
 * who may do what: core does, through the calls below and the one role
 * table (bundleActions) that also decides which buttons a page shows.
 */
import { bundleActions, INDEX, LOG, parseIndex, Refused, type BundleActions, type IndexEntry, type BundleId, type BundleSummary, type Core, type HostCheck, type InstallRole, type Principal } from "@10x-wiki/core";
import * as views from "./views";

export interface WebApp {
  readonly core: Core;
  readonly principal: Principal;
  /** Cache-busts the stylesheet and scripts: the host passes a hash of their contents. */
  readonly version: string;
  /** The install's MCP address, shown in the footer. */
  readonly mcpUrl: string;
  /** Name, copyright and licence links, from the brand package via the host. */
  readonly licence?: views.LicenceNotice;
  /**
   * The session's form token. Every form that changes something carries
   * it, and the host checks it (and the Origin) before a POST gets here.
   */
  readonly csrf: string;
  /** A POST's fields, read by the host after its checks. */
  readonly form?: URLSearchParams;
  /** The file sent with an upload form (restore, S7), read by the host after the same checks. */
  readonly upload?: Uint8Array | null;
  readonly now?: () => Date;
  /**
   * Where the sign-out form ends up when the identity provider has its own
   * sign-out (D44): its origin, added to the CSP's form-action.
   */
  readonly signOutOrigin?: string;
  /**
   * Event codes for failures we did not expect. Never page content, paths,
   * search words, emails or tokens (spec 7.1).
   */
  readonly log?: (event: { event: string; code: string }) => void;
  /** The host's running checks and release facts (S8). Absent in tests that don't need them. */
  readonly ops?: WebOps;
}

/**
 * What the host knows about running this install (S8): its checks for
 * Admin → Health, and the newest release. The surface shows them; core
 * decides who may see them.
 */
export interface WebOps {
  /** The released version this install runs, such as 0.1.0. Shown in the footer. */
  readonly release: string;
  /** The host's checks (secrets, the sign-in provider, KV, Durable Objects), not yet run. */
  checks(): readonly HostCheck[];
  /**
   * The deeper sign-in checks, made with a read-only Cloudflare token the
   * admin pastes for this one check. Never stored or logged. Null when the
   * host can't make them.
   */
  readonly accessChecks: ((token: string) => readonly HostCheck[]) | null;
  /** The newest released version, or null if it isn't known. */
  latestVersion(): Promise<string | null>;
  /** Where an install admin applies an update, or null. */
  readonly updateLink: string | null;
  /** Built by Cloudflare from a Git repository: updates come from Sync fork on GitHub (Q3). */
  readonly fromGit?: boolean;
  /** The read-only token's template link, for the deeper check. */
  readonly checkTokenLink: string;
  /** Where the person deletes that token afterwards. */
  readonly tokensPage: string;
}

export interface Ctx {
  readonly app: WebApp;
  readonly url: URL;
  readonly frame: views.Frame;
  readonly post: boolean;
  /** A POST from the shell script that asked for a short JSON answer (UI-SPEC 2.4). */
  readonly json?: boolean;
  /** Empty for a GET. */
  readonly form: URLSearchParams;
  readonly now: Date;
  readonly installRole: InstallRole | null;
}

/** The bundle as the person sees it in their list, or null if they have no role in it. */
export async function summaryOf(ctx: Ctx, bundle: BundleId): Promise<BundleSummary | null> {
  return (await ctx.app.core.listBundles(ctx.app.principal)).find((b) => b.id === bundle) ?? null;
}

/** As summaryOf, refusing the way core does when there's no role (A4: the same whether or not it exists). */
export async function readableSummary(ctx: Ctx, bundle: BundleId): Promise<BundleSummary> {
  const found = await summaryOf(ctx, bundle);
  if (!found) throw new Refused("no_access", views.NO_ACCESS_TITLE);
  return found;
}

/** What the person may do in this bundle: core's table. */
export const actionsFor = (ctx: Ctx, summary: { role: BundleSummary["role"]; personal: boolean } | null, personal = summary?.personal ?? false): BundleActions =>
  bundleActions(summary?.role ?? null, ctx.installRole, personal);

/** The bundle's index as page titles, or null if it has none of ours. Reading it authorises the read. */
export const indexOf = (ctx: Ctx, bundle: BundleId) => indexFor(ctx.app, bundle);

/** As indexOf, for code that runs before a handler has its Ctx (the shell's tree). */
export async function indexFor(app: WebApp, bundle: BundleId): Promise<Map<string, IndexEntry> | null> {
  try {
    return parseIndex((await app.core.read(app.principal, bundle, INDEX)).content);
  } catch (error) {
    if (error instanceof Refused && error.code === "not_found") return null;
    throw error;
  }
}

/**
 * The bundle's pages, from its index, for finding where a [[wikilink]] goes
 * and marking one that goes nowhere. Undefined without an index: links then
 * go to the path they name.
 */
export const pagesIn = (index: ReadonlyMap<string, IndexEntry> | null): ReadonlySet<string> | undefined =>
  index ? new Set([...index.keys(), INDEX, LOG]) : undefined;

export async function titlesOf(ctx: Ctx, bundle: BundleId): Promise<Map<string, string>> {
  return new Map([...((await indexOf(ctx, bundle)) ?? [])].map(([p, e]) => [p, e.title]));
}

/** A required text field, trimmed and capped. */
export const field = (ctx: Ctx, name: string, max = 300) => (ctx.form.get(name) ?? "").slice(0, max);
