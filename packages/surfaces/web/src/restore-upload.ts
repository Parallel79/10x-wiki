/**
 * Opens an uploaded zip for core's restore (S7). The zip reader refuses a
 * malformed or hostile file before anything is unpacked; core then decides
 * what to unpack and checks it again.
 */
import { RESTORE_LIMITS, type RestoreArchive } from "@10x-wiki/core";
import { openZip, ZipRefused } from "./zip";

/** A bundle folder as the manifest names it. */
export const BUNDLE_FOLDER_HINT = /^bundles\/[a-z0-9][a-z0-9-]{0,80}$/;

/** Entries in the whole zip, folders included: a restore's files plus every other bundle's. */
const MAX_ZIP_ENTRIES = 20_000;

export function openUpload(bytes: Uint8Array | null): { archive: RestoreArchive } | { problem: string } {
  if (!bytes || bytes.length === 0) return { problem: "Choose the zip file to restore from." };
  try {
    const zip = openZip(bytes, { entries: Math.max(MAX_ZIP_ENTRIES, RESTORE_LIMITS.files) });
    return { archive: { files: zip.files, text: (path) => zip.text(path) } };
  } catch (error) {
    if (error instanceof ZipRefused) return { problem: error.message };
    return { problem: "This file isn't a zip, or it's damaged." };
  }
}

/** A skill pack's zip (SK7): the same reader, with its own words. Core decides what to unpack. */
export function openPack(bytes: Uint8Array | null): { archive: RestoreArchive } | { problem: string } {
  if (!bytes || bytes.length === 0) return { problem: "Choose the zip file to import." };
  return openUpload(bytes);
}
