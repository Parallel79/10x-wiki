/**
 * Settings conformance (D75): install settings are stored as given, read
 * back by the next call, and removed with null.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { CallContext, Settings } from "@10x-wiki/interfaces";

export interface SettingsHarness {
  settings: Settings;
}

const sam: CallContext = { principal: { type: "person", id: "sam@example.com", email: "sam@example.com" }, credential: null };

export function settingsConformance(name: string, makeHarness: () => Promise<SettingsHarness>) {
  describe(`Settings conformance: ${name}`, () => {
    let settings: Settings;
    beforeEach(async () => {
      settings = (await makeHarness()).settings;
    });

    it("starts empty", async () => {
      expect(await settings.all(sam)).toEqual({});
    });

    it("stores a value exactly as given, and the next read sees it", async () => {
      await settings.set(sam, "terms", '{"one":"memory bank","many":"memory banks"}');
      expect(await settings.all(sam)).toEqual({ terms: '{"one":"memory bank","many":"memory banks"}' });
    });

    it("replaces a value, keeps other keys, and removes one with null", async () => {
      await settings.set(sam, "terms", "a");
      await settings.set(sam, "other", "b");
      await settings.set(sam, "terms", "c");
      expect(await settings.all(sam)).toEqual({ terms: "c", other: "b" });
      await settings.set(sam, "terms", null);
      expect(await settings.all(sam)).toEqual({ other: "b" });
      await settings.set(sam, "missing", null); // removing what isn't there is fine
      expect(await settings.all(sam)).toEqual({ other: "b" });
    });

    it("hands back a copy: changing it changes nothing stored", async () => {
      await settings.set(sam, "terms", "a");
      const read = (await settings.all(sam)) as Record<string, string>;
      read.terms = "changed";
      expect(await settings.all(sam)).toEqual({ terms: "a" });
    });
  });
}
