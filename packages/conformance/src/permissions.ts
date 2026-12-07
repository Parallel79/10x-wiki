/**
 * Permissions conformance (spec 2.2, 2.3 rule 7, spec 5).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { INSTALL, type CallContext, type Permissions } from "@10x-wiki/interfaces";
import { rejectsWith } from "./helpers";

export interface PermissionsHarness {
  permissions: Permissions;
  /**
   * Optional. The context to call as a given person, with whatever credential
   * the backend needs (Drive: their Google token). Default: credential null.
   */
  contextFor?: (email: string) => CallContext;
}

const plainContext = (email: string): CallContext => ({
  principal: { type: "person", id: email.toLowerCase(), email: email.toLowerCase() },
  credential: null,
});
const A = "test:bundle-a";
const B = "test:bundle-b";

export function permissionsConformance(name: string, makeHarness: () => Promise<PermissionsHarness>) {
  describe(`Permissions conformance: ${name}`, () => {
    let p: Permissions;
    /** Calls as this person. */
    let person: (email: string) => CallContext;
    /** The admin making member changes. */
    let by: CallContext;
    beforeEach(async () => {
      const h = await makeHarness();
      p = h.permissions;
      person = h.contextFor ?? plainContext;
      by = person("admin@example.com");
    });

    it("refuses member changes when the backend does not manage members", async (t) => {
      if (p.capabilities.managesMembers) return t.skip();
      await rejectsWith(p.setRole(by, INSTALL, "ana@example.com", "member"), "unsupported");
    });

    describe("when it manages members", () => {
      beforeEach((t) => {
        if (!p.capabilities.managesMembers) t.skip();
      });

      it("gives an unknown person nothing", async () => {
        const nobody = person("nobody@example.com");
        expect(await p.isMember(nobody)).toBe(false);
        expect(await p.roleFor(nobody, INSTALL)).toBeNull();
        expect(await p.roleFor(nobody, A)).toBeNull();
        expect(await p.listMembers(by, INSTALL)).toEqual([]);
      });

      it("adds an install admin", async () => {
        const m = await p.setRole(by, INSTALL, "ana@example.com", "admin");
        expect(m).toMatchObject({ email: "ana@example.com", role: "admin" });
        expect(typeof m.id).toBe("string");
        expect(await p.isMember(person("ana@example.com"))).toBe(true);
        expect(await p.roleFor(person("ana@example.com"), INSTALL)).toBe("admin");
        expect(await p.roleFor(person("ana@example.com"), A)).toBeNull();
      });

      it("treats emails case-insensitively and stores them lower-cased", async () => {
        const m = await p.setRole(by, INSTALL, "  Ana@Example.COM ", "member");
        expect(m.email).toBe("ana@example.com");
        expect(await p.isMember({ principal: { type: "person", id: "x", email: "ANA@example.com" }, credential: null })).toBe(true);
      });

      it("invites someone new through a bundle role: they become an install member", async () => {
        await p.setRole(by, A, "cy@example.com", "viewer");
        const cy = person("cy@example.com");
        expect(await p.isMember(cy)).toBe(true);
        expect(await p.roleFor(cy, INSTALL)).toBe("member");
        expect(await p.roleFor(cy, A)).toBe("viewer");
        expect((await p.listMembers(by, INSTALL)).map((m) => [m.email, m.role])).toEqual([["cy@example.com", "member"]]);
      });

      it("does not demote an install admin who is given a bundle role", async () => {
        await p.setRole(by, INSTALL, "ana@example.com", "admin");
        await p.setRole(by, A, "ana@example.com", "viewer");
        expect(await p.roleFor(person("ana@example.com"), INSTALL)).toBe("admin");
      });

      it("changes a role in place, keeping the member id", async () => {
        const first = await p.setRole(by, A, "cy@example.com", "viewer");
        const second = await p.setRole(by, A, "cy@example.com", "contributor");
        expect(second.id).toBe(first.id);
        expect(await p.roleFor(person("cy@example.com"), A)).toBe("contributor");
        expect(await p.listMembers(by, A)).toEqual([{ id: first.id, email: "cy@example.com", role: "contributor" }]);
      });

      it("uses one opaque id per person across scopes", async () => {
        const inA = await p.setRole(by, A, "cy@example.com", "viewer");
        const inB = await p.setRole(by, B, "cy@example.com", "admin");
        const inInstall = (await p.listMembers(by, INSTALL))[0]!;
        expect(inB.id).toBe(inA.id);
        expect(inInstall.id).toBe(inA.id);
        expect(inA.id).not.toContain("cy@example.com"); // opaque, not the email (rule 2)
      });

      it("keeps bundles apart", async () => {
        await p.setRole(by, A, "cy@example.com", "admin");
        expect(await p.roleFor(person("cy@example.com"), B)).toBeNull();
        expect(await p.listMembers(by, B)).toEqual([]);
      });

      it("lists members sorted by email", async () => {
        for (const email of ["zed@example.com", "ana@example.com", "mo@example.com"]) await p.setRole(by, A, email, "viewer");
        expect((await p.listMembers(by, A)).map((m) => m.email)).toEqual(["ana@example.com", "mo@example.com", "zed@example.com"]);
      });

      it.each([
        [INSTALL, "ana@example.com", "viewer"],
        [INSTALL, "ana@example.com", "contributor"],
        [A, "ana@example.com", "member"],
        [A, "ana@example.com", "owner"],
        [A, "not-an-email", "viewer"],
        [A, "", "viewer"],
      ])("refuses setRole(%s, %s, %s) as invalid", async (scope, email, role) => {
        await rejectsWith(p.setRole(by, scope, email, role as never), "invalid");
        expect(await p.listMembers(by, INSTALL)).toEqual([]);
      });

      it("removes from one bundle only", async () => {
        const m = await p.setRole(by, A, "cy@example.com", "contributor");
        await p.setRole(by, B, "cy@example.com", "viewer");
        expect(await p.removeMember(by, A, m.id)).toBe(true);
        expect(await p.removeMember(by, A, m.id)).toBe(false);
        const cy = person("cy@example.com");
        expect(await p.roleFor(cy, A)).toBeNull();
        expect(await p.roleFor(cy, B)).toBe("viewer");
        expect(await p.isMember(cy)).toBe(true);
      });

      it("removes from the install and every bundle at once", async () => {
        const m = await p.setRole(by, A, "cy@example.com", "contributor");
        await p.setRole(by, B, "cy@example.com", "viewer");
        expect(await p.removeMember(by, INSTALL, m.id)).toBe(true);
        const cy = person("cy@example.com");
        expect(await p.isMember(cy)).toBe(false);
        expect(await p.roleFor(cy, INSTALL)).toBeNull();
        expect(await p.roleFor(cy, A)).toBeNull();
        expect(await p.roleFor(cy, B)).toBeNull();
        expect(await p.listMembers(by, A)).toEqual([]);
        expect(await p.removeMember(by, INSTALL, m.id)).toBe(false);
      });

      it("sees a removal on the very next call (D12)", async () => {
        const m = await p.setRole(by, INSTALL, "cy@example.com", "member");
        expect(await p.isMember(person("cy@example.com"))).toBe(true);
        await p.removeMember(by, INSTALL, m.id);
        expect(await p.isMember(person("cy@example.com"))).toBe(false);
      });

      it("lets a removed person be invited again, with no old roles", async () => {
        const m = await p.setRole(by, A, "cy@example.com", "admin");
        await p.removeMember(by, INSTALL, m.id);
        await p.setRole(by, B, "cy@example.com", "viewer");
        expect(await p.roleFor(person("cy@example.com"), A)).toBeNull();
        expect(await p.roleFor(person("cy@example.com"), B)).toBe("viewer");
      });

      it("returns false when removing an unknown id", async () => {
        expect(await p.removeMember(by, INSTALL, "no-such-member")).toBe(false);
      });

      it("keeps one session key per member until it is replaced (F12)", async () => {
        const m = await p.setRole(by, INSTALL, "cy@example.com", "member");
        expect(await p.sessionKey(person("nobody@example.com"))).toBeNull();
        const first = await p.sessionKey(person("cy@example.com"));
        expect(first?.member).toBe(m.id);
        expect(first?.key).toMatch(/^[0-9a-f]{64}$/);
        expect(await p.sessionKey(person("CY@example.com"))).toEqual(first);
        expect(await p.sessionKey(person("ana@example.com"))).toBeNull();
        expect(await p.renewSessionKey(by, m.id)).toBe(true);
        const second = await p.sessionKey(person("cy@example.com"));
        expect(second?.member).toBe(m.id);
        expect(second?.key).not.toBe(first?.key);
        expect(await p.renewSessionKey(by, "no-such-member")).toBe(false);
      });

      it("forgets the session key on removal: an invite later starts with a new member id and key (F12)", async () => {
        const m = await p.setRole(by, INSTALL, "cy@example.com", "member");
        const before = await p.sessionKey(person("cy@example.com"));
        await p.removeMember(by, INSTALL, m.id);
        expect(await p.sessionKey(person("cy@example.com"))).toBeNull();
        await p.setRole(by, INSTALL, "cy@example.com", "member");
        const after = await p.sessionKey(person("cy@example.com"));
        expect(after?.key).not.toBe(before?.key);
        expect(after?.member).not.toBe(before?.member);
      });
    });
  });
}
