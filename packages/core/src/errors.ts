import { isAdapterError } from "@10x-wiki/interfaces";
import { W } from "./marks";

export type RefusalCode =
  | "not_signed_in"
  | "not_a_member"
  | "no_access" // not a member of this bundle (or it does not exist: we do not say which)
  | "read_only" // a viewer tried to change something
  | "not_found" // page or change not found in a bundle the caller can read
  | "bad_format" // the change breaks the page format or layout rules
  | "stale" // a base revision is no longer current
  | "duplicate_source" // this source_id is already filed in the bundle
  | "locked" // someone else is saving to this bundle
  | "conflict" // undo refused: later edits touched the same pages
  | "already_undone"
  | "unknown_topic"
  | "unavailable"; // storage failed; nothing was applied

/** A refusal core makes on purpose. Its message is safe to show the person. */
export class Refused extends Error {
  constructor(
    readonly code: RefusalCode,
    message: string,
    /** The pages it is about, where that helps (stale, conflict, bad format). */
    readonly paths: readonly string[] = [],
  ) {
    super(message);
    this.name = "Refused";
  }
}

/** Turns an adapter's error into a refusal in plain words. Anything else is a bug and is rethrown. */
export function refusalFrom(error: unknown): never {
  if (error instanceof Refused) throw error;
  if (!isAdapterError(error)) throw error;
  const paths = [...error.paths];
  const list = paths.length ? ` (${paths.join(", ")})` : "";
  switch (error.code) {
    case "stale":
      throw new Refused("stale", `Someone changed these pages since you read them${list}. Read them again, redo your edit on the new text, and save again. Nothing was saved.`, paths);
    case "conflict":
      throw new Refused("conflict", `Can't undo: later changes edited the same pages${list}. Undo those first, or edit the pages by hand. Nothing was changed.`, paths);
    case "already_undone":
      throw new Refused("already_undone", "That change was already undone.");
    case "locked":
      throw new Refused("locked", `Someone else is saving to this ${W.one} right now. Try again in a moment.`);
    case "not_found":
      throw new Refused("not_found", "Not found.");
    case "invalid":
      throw new Refused("bad_format", `${error.message}${list}`, paths);
    default:
      throw new Refused("unavailable", "Storage is not answering right now. Nothing was saved. Try again in a minute.");
  }
}
