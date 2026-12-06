/**
 * Audit conformance (S6 decision 9): the install's audit log stores entries
 * in order, never changes them, and pages through them newest first.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { INSTALL, type Audit, type CallContext, type NewAuditEntry } from "@10x-wiki/interfaces";

export interface AuditHarness {
  audit: Audit;
}

const as = (email: string): CallContext => ({ principal: { type: "person", id: email, email }, credential: null });
const sam = as("sam@example.com");

const entry = (n: number, extra: Partial<NewAuditEntry> = {}): NewAuditEntry => ({
  action: "bundle_role",
  time: new Date(Date.UTC(2026, 11, 5, 9, 0, n)).toISOString(),
  subject: `p${n}@example.com`,
  scope: "test:bundle-a",
  bundleName: "Leadership",
  personal: false,
  role: "viewer",
  failedOf: null,
  ...extra,
});

export function auditConformance(name: string, makeHarness: () => Promise<AuditHarness>) {
  describe(`Audit conformance: ${name}`, () => {
    let audit: Audit;
    beforeEach(async () => {
      audit = (await makeHarness()).audit;
    });

    it("starts empty", async () => {
      expect(await audit.list(sam)).toEqual({ entries: [], cursor: null });
    });

    it("records an entry with an opaque id and the caller as actor", async () => {
      const e = await audit.record(sam, entry(1));
      expect(e).toEqual({ ...entry(1), id: e.id, actor: "sam@example.com" });
      expect(typeof e.id).toBe("string");
      expect(e.id.length).toBeGreaterThan(0);
      expect((await audit.list(sam)).entries).toEqual([e]);
    });

    it("keeps every field as given, including install scope and nulls", async () => {
      const given = entry(2, { action: "bundle_created", subject: null, scope: INSTALL, bundleName: null, role: null, personal: true });
      const e = await audit.record(as("ana@example.com"), given);
      expect((await audit.list(sam)).entries[0]).toEqual({ ...given, id: e.id, actor: "ana@example.com" });
    });

    it("lists newest first, in the order recorded even when times tie", async () => {
      const a = await audit.record(sam, entry(1));
      const b = await audit.record(sam, entry(1, { subject: "second@example.com" }));
      const c = await audit.record(sam, entry(1, { subject: "third@example.com" }));
      expect((await audit.list(sam)).entries.map((e) => e.id)).toEqual([c.id, b.id, a.id]);
    });

    it("pages through every entry exactly once", async () => {
      const ids: string[] = [];
      for (let n = 0; n < 7; n++) ids.push((await audit.record(sam, entry(n))).id);
      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await audit.list(sam, { limit: 3, ...(cursor ? { cursor } : {}) });
        expect(page.entries.length).toBeLessThanOrEqual(3);
        seen.push(...page.entries.map((e) => e.id));
        cursor = page.cursor ?? undefined;
        pages++;
      } while (cursor && pages < 10);
      expect(seen).toEqual([...ids].reverse());
      expect(pages).toBe(3);
    });

    it("records a failed change as a second entry naming the first", async () => {
      const first = await audit.record(sam, entry(1));
      const failed = await audit.record(sam, entry(2, { failedOf: first.id }));
      const listed = (await audit.list(sam)).entries;
      expect(listed.map((e) => e.failedOf)).toEqual([first.id, null]);
      expect(listed[0]!.id).toBe(failed.id);
    });

    it("filters by action, newest first, paging only through matches (S7)", async () => {
      const ids: string[] = [];
      for (let n = 0; n < 9; n++) {
        const e = await audit.record(sam, entry(n, n % 3 === 0 ? { action: "downloaded", subject: null, scope: INSTALL, bundleName: null, role: null } : {}));
        if (n % 3 === 0) ids.push(e.id);
      }
      await audit.record(sam, entry(20, { action: "restored", subject: null, scope: INSTALL, role: null }));
      const first = await audit.list(sam, { actions: ["downloaded"], limit: 2 });
      expect(first.entries.map((e) => e.id)).toEqual([ids[2], ids[1]]);
      expect(first.entries.every((e) => e.action === "downloaded")).toBe(true);
      expect(first.cursor).not.toBeNull();
      const second = await audit.list(sam, { actions: ["downloaded"], limit: 2, cursor: first.cursor! });
      expect(second.entries.map((e) => e.id)).toEqual([ids[0]]);
      expect(second.cursor).toBeNull();
      const both = await audit.list(sam, { actions: ["downloaded", "restored"], limit: 10 });
      expect(both.entries.map((e) => e.action)).toEqual(["restored", "downloaded", "downloaded", "downloaded"]);
      expect((await audit.list(sam, { actions: ["clone_link"] })).entries).toEqual([]);
    });

    it("does not let a caller change a recorded entry through the returned object", async () => {
      const e = await audit.record(sam, entry(1));
      try {
        (e as { subject: string }).subject = "changed@example.com";
      } catch {
        // frozen is fine too
      }
      expect((await audit.list(sam)).entries[0]!.subject).toBe("p1@example.com");
    });
  });
}
