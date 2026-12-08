/**
 * The sync API (Obsidian plugin spec S-1; D91): a small JSON surface for the
 * 10x Wiki Sync plugin. Thin, like the MCP surface: each route checks the
 * shape of its input, calls one core function and formats the answer. Core
 * authorises every call with the same function the MCP tools use, and every
 * write goes through save. Imports only @10x-wiki/core and zod (D4).
 *
 *   GET  /api/sync/me              who the device is signed in as (O1)
 *   GET  /api/sync/vaults
 *   GET  /api/sync/{vault}/changes[?since=<cursor>]
 *   POST /api/sync/{vault}/read    { paths: [...] }
 *   POST /api/sync/{vault}/save    { changes: [...], summary? }
 *
 * The host has already proven who is calling (a device token) and applied
 * the device's rate limit. Answers are JSON, never cached. Refusals are
 * { error, message, paths } with the HTTP status the code implies; the
 * message is core's, safe to show the person.
 */
import { z } from "zod";
import { Refused, type Core, type Principal, type RefusalCode } from "@10x-wiki/core";

export const SYNC_ROUTE = "/api/sync";
/** A request body the sync API reads at most (the same cap as /mcp). A save batch is sent in smaller pieces. */
export const MAX_SYNC_BODY = 4 * 1024 * 1024;

export interface SyncContext {
  readonly core: Core;
  /** Already authenticated by the host through core, from a device token. */
  readonly principal: Principal;
  /** The device's label, kept on every change it makes (S-5). */
  readonly device: string;
  /** Event codes only, never content or tokens (spec 7.1). */
  readonly log?: (event: Record<string, unknown>) => void;
}

export const isSyncPath = (pathname: string) => pathname === SYNC_ROUTE || pathname.startsWith(`${SYNC_ROUTE}/`);

const STATUS: Record<RefusalCode, number> = {
  not_signed_in: 401,
  not_a_member: 403,
  no_access: 403,
  read_only: 403,
  not_found: 404,
  bad_format: 400,
  stale: 409,
  duplicate_source: 409,
  locked: 409,
  conflict: 409,
  already_undone: 409,
  unknown_topic: 400,
  unavailable: 503,
};

/** The headers every sync answer carries. No CORS headers: the plugin's requests don't need them, and pages on other sites mustn't read us. */
export function syncHeaders(extra: Record<string, string> = {}): Headers {
  return new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extra,
  });
}

export function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: syncHeaders(extra) });
}

/** A refusal as the plugin reads it. */
export function refusal(status: number, error: string, message: string, paths: readonly string[] = [], extra: Record<string, string> = {}): Response {
  return json(status, { error, message, paths }, extra);
}

const notePath = z.string().min(1).max(400);
const revision = z.string().min(1).max(200);
const ReadBody = z.object({ paths: z.array(notePath).min(1).max(1000) }).strict();
const Change = z
  .object({
    path: notePath,
    content: z.string().optional(),
    delete: z.literal(true).optional(),
    from: notePath.optional(),
    base_revision: revision.nullable().optional(),
  })
  .strict();
const SaveBody = z.object({ changes: z.array(Change).min(1).max(1000), summary: z.string().max(1000).nullable().optional() }).strict();

class BadRequest extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The body as JSON, read up to MAX_SYNC_BODY. */
async function body(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) throw new BadRequest(415, "bad_format", "Send the body as JSON (content-type: application/json).");
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_SYNC_BODY) throw new BadRequest(413, "too_large", `A request may be at most ${MAX_SYNC_BODY / (1024 * 1024)} MB. Send fewer notes at a time.`);
  if (!request.body) throw new BadRequest(400, "bad_format", "The body is empty.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_SYNC_BODY) {
      await reader.cancel().catch(() => undefined);
      throw new BadRequest(413, "too_large", `A request may be at most ${MAX_SYNC_BODY / (1024 * 1024)} MB. Send fewer notes at a time.`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new BadRequest(400, "bad_format", "The body isn't valid UTF-8.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new BadRequest(400, "bad_format", "The body isn't valid JSON.");
  }
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    const first = r.error.issues[0];
    const where = first?.path.length ? ` at ${first.path.join(".")}` : "";
    throw new BadRequest(400, "bad_format", `The request isn't in the expected shape${where}: ${first?.message ?? "invalid"}.`);
  }
  return r.data;
}

/** The vault id in /api/sync/{vault}/…, decoded, or null. */
function vaultOf(segment: string): string | null {
  try {
    const id = decodeURIComponent(segment);
    return id.length > 0 && id.length <= 200 && !/[\u0000-\u001f\u007f/]/.test(id) ? id : null;
  } catch {
    return null;
  }
}

const notAllowed = (allow: string) => refusal(405, "method_not_allowed", `Use ${allow} here.`, [], { allow });
const notFound = () => refusal(404, "not_found", "There is no such sync address.");

/** Handles one /api/sync request. Every refusal is JSON. */
export async function handleSync(request: Request, ctx: SyncContext): Promise<Response> {
  const url = new URL(request.url);
  const rest = url.pathname.slice(SYNC_ROUTE.length).split("/").filter((s, i) => i > 0 || s !== "");
  const { core, principal } = ctx;
  const acting = { trigger: "obsidian", device: ctx.device } as const;
  try {
    if (rest.length === 1 && rest[0] === "me") {
      // The plugin's "Signed in as …", and its check that the sign-in still works (D95).
      if (request.method !== "GET") return notAllowed("GET");
      return json(200, { email: principal.email, device: ctx.device });
    }
    if (rest.length === 1 && rest[0] === "vaults") {
      if (request.method !== "GET") return notAllowed("GET");
      const vaults = await core.syncVaults(principal);
      return json(200, { vaults: vaults.map((v) => ({ id: v.id, name: v.name, description: v.description, personal: v.personal, role: v.role })) });
    }
    if (rest.length !== 2) return notFound();
    const vault = vaultOf(rest[0]!);
    if (!vault) return notFound();
    switch (rest[1]) {
      case "changes": {
        if (request.method !== "GET") return notAllowed("GET");
        const since = url.searchParams.get("since");
        const feed = await core.syncChanges(principal, vault, since && since !== "" ? since : null);
        return json(200, { cursor: feed.cursor, full: feed.full, notes: feed.notes });
      }
      case "read": {
        if (request.method !== "POST") return notAllowed("POST");
        const { paths } = parse(ReadBody, await body(request));
        const got = await core.syncRead(principal, vault, paths);
        return json(200, { notes: got.notes, missing: got.missing, later: got.later });
      }
      case "save": {
        if (request.method !== "POST") return notAllowed("POST");
        const input = parse(SaveBody, await body(request));
        const saved = await core.syncSave(
          principal,
          {
            bundle: vault,
            summary: input.summary ?? null,
            changes: input.changes.map((c) => ({
              path: c.path,
              ...(c.content !== undefined ? { content: c.content } : {}),
              ...(c.delete ? { delete: true } : {}),
              ...(c.from !== undefined ? { from: c.from } : {}),
              baseRevision: c.base_revision ?? null,
            })),
          },
          acting,
        );
        return json(200, { change_id: saved.changeId, revisions: saved.revisions, search_updated: saved.searchUpdated });
      }
      default:
        return notFound();
    }
  } catch (error) {
    if (error instanceof BadRequest) return refusal(error.status, error.code, error.message);
    if (error instanceof Refused) {
      ctx.log?.({ event: "sync_refused", code: error.code });
      return refusal(STATUS[error.code] ?? 400, error.code, error.message, error.paths, error.code === "locked" ? { "retry-after": "2" } : error.code === "unavailable" ? { "retry-after": "30" } : {});
    }
    throw error;
  }
}
