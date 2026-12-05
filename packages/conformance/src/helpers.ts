import { expect } from "vitest";
import { isAdapterError, type AdapterErrorCode, type Principal, type StorageContext } from "@10x-wiki/interfaces";

export const ana: Principal = { type: "person", id: "ana@example.com", email: "ana@example.com" };
export const bo: Principal = { type: "person", id: "bo@example.com", email: "bo@example.com" };
export const ctx: StorageContext = { principal: ana, credential: null };

/** Asserts the promise rejects with an AdapterError of this code; returns it. */
export async function rejectsWith(promise: Promise<unknown>, code: AdapterErrorCode) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, `expected AdapterError ${code}`).toBeDefined();
  expect(isAdapterError(error), `expected an AdapterError, got ${String(error)}`).toBe(true);
  expect((error as { code: string }).code).toBe(code);
  return error as { code: AdapterErrorCode; paths: readonly string[] };
}
