/**
 * Shared types and the one error type every adapter throws (spec 2.3).
 *
 * Rule 2: revisions, change ids and member ids are opaque strings. Core
 * compares them for equality and passes them back; it never parses them.
 */

/** "<backend>:<opaque>", for example "artifacts:x7f2". Carries the backend (rule 6). */
export type BundleId = string;
/** Opaque. Changes whenever a page's content changes. */
export type Revision = string;
/** Opaque. */
export type ChangeId = string;
/** Opaque. */
export type MemberId = string;

/** The install as a whole, for membership and install-level roles. Never a valid BundleId (no colon). */
export const INSTALL = "install" as const;
export type Scope = BundleId | typeof INSTALL;

export function bundleId(backend: string, local: string): BundleId {
  if (!/^[a-z][a-z0-9-]*$/.test(backend) || local.length === 0) throw new TypeError("bad bundle id parts");
  return `${backend}:${local}`;
}

/** The backend a bundle lives in (rule 6). The rest of the id stays opaque. */
export function backendOf(bundle: BundleId): string {
  const i = bundle.indexOf(":");
  if (i <= 0) throw new TypeError(`not a bundle id: ${bundle}`);
  return bundle.slice(0, i);
}

export type AdapterErrorCode =
  | "not_found" // bundle, page or change does not exist
  | "stale" // a base revision no longer matches (or a page to create already exists)
  | "conflict" // undo refused: later edits touched the same pages
  | "already_undone" // undo refused: the change was already reverted
  | "invalid" // malformed input (empty change, duplicate path, bad role)
  | "unsupported" // the backend cannot do this (see capabilities)
  | "locked" // the bundle lock could not be taken in time
  | "unavailable"; // the backend failed; nothing was applied

/**
 * The only error adapters throw on purpose. Checked by `code`, never by
 * class identity, so it survives RPC boundaries (see isAdapterError).
 */
export class AdapterError extends Error {
  constructor(
    readonly code: AdapterErrorCode,
    message: string,
    /** For stale and conflict: the paths that caused it. */
    readonly paths: readonly string[] = [],
  ) {
    super(message);
    this.name = "AdapterError";
  }
}

export function isAdapterError(error: unknown, code?: AdapterErrorCode): error is AdapterError {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AdapterError" &&
    typeof (error as { code?: unknown }).code === "string" &&
    (code === undefined || (error as { code: string }).code === code)
  );
}
