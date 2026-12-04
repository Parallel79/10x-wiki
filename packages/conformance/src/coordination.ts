/**
 * Coordination conformance (spec 6, design rule 11.4).
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Coordination } from "@10x-wiki/interfaces";
import { rejectsWith } from "./helpers";

export interface CoordinationHarness {
  coordination: Coordination;
}

// Typed here so the suite runs in Node and in workerd without runtime types.
const { setTimeout } = globalThis as unknown as { setTimeout(fn: () => void, ms: number): unknown };
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function coordinationConformance(name: string, makeHarness: () => Promise<CoordinationHarness>) {
  describe(`Coordination conformance: ${name}`, () => {
    let c: Coordination;
    beforeEach(async () => {
      c = (await makeHarness()).coordination;
    });

    it("returns what fn returns", async () => {
      expect(await c.withBundleLock("test:a", async () => 42)).toBe(42);
    });

    it("never overlaps calls for the same bundle", async () => {
      let inside = 0;
      let most = 0;
      const order: number[] = [];
      await Promise.all(
        [1, 2, 3, 4].map((n) =>
          c.withBundleLock("test:a", async () => {
            inside++;
            most = Math.max(most, inside);
            await pause(5);
            order.push(n);
            inside--;
          }),
        ),
      );
      expect(most).toBe(1);
      expect(order.sort()).toEqual([1, 2, 3, 4]);
    });

    it("does not make different bundles wait for each other", async () => {
      let release!: () => void;
      const held = c.withBundleLock("test:a", () => new Promise<void>((r) => (release = r)));
      await pause(1);
      expect(await c.withBundleLock("test:b", async () => "b", { waitMs: 200 })).toBe("b");
      release();
      await held;
    });

    it("releases the lock when fn throws", async () => {
      await expect(c.withBundleLock("test:a", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
      expect(await c.withBundleLock("test:a", async () => "next", { waitMs: 200 })).toBe("next");
    });

    it("gives up with locked when the wait is too long, without running fn", async () => {
      let release!: () => void;
      const held = c.withBundleLock("test:a", () => new Promise<void>((r) => (release = r)));
      await pause(1);
      let ran = false;
      await rejectsWith(c.withBundleLock("test:a", async () => (ran = true), { waitMs: 20 }), "locked");
      expect(ran).toBe(false);
      release();
      await held;
      expect(await c.withBundleLock("test:a", async () => "free")).toBe("free");
    });
  });
}
