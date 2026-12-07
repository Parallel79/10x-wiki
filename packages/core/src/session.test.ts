import { describe, expect, it, vi } from "vitest";
import type { CallContext, Identity, Permissions, Principal, StorageCredential } from "@10x-wiki/interfaces";
import { createCore, Refused } from "./index";

const ana: Principal = { type: "person", id: "ana@example.com", email: "ana@example.com" };

function setup(members: string[], credential: StorageCredential | null = null) {
  const revoke = vi.fn(async () => 2);
  const identity: Identity = {
    provider: "fake",
    signInUrl: () => "https://idp.test",
    completeSignIn: async () => ana,
    principal: (record) =>
      record && typeof record === "object" && "email" in record ? (record as Principal) : null,
    revoke,
    storageCredential: async () => credential,
  };
  const isMember = vi.fn(async (ctx: CallContext) => members.includes(ctx.principal.email));
  const refuse = () => Promise.reject(new Error("not used here"));
  const keys = new Map<string, string>();
  const permissions: Permissions = {
    capabilities: { managesMembers: true },
    isMember,
    roleFor: refuse,
    setRole: refuse,
    removeMember: refuse,
    listMembers: refuse,
    sessionKey: async (ctx) => (members.includes(ctx.principal.email) ? { member: `m-${ctx.principal.email}`, key: keys.get(ctx.principal.email) ?? "a".repeat(64) } : null),
    renewSessionKey: async () => true,
  };
  // Session tests touch no bundle; storage, search and the lock are never called.
  const unused = {} as never;
  return { core: createCore({ version: "t", identity, permissions, storage: unused, search: unused, coordination: unused, audit: unused }), revoke, isMember, members, keys };
}

const refusal = (code: string) => expect.objectContaining({ name: "Refused", code });

describe("sign-in gate", () => {
  it("admits a member", async () => {
    await expect(setup(["ana@example.com"]).core.admit(ana)).resolves.toBe(ana);
  });

  it("refuses an unknown person, naming the email they proved", async () => {
    const attempt = setup([]).core.admit(ana);
    await expect(attempt).rejects.toEqual(refusal("not_a_member"));
    await expect(attempt).rejects.toThrow(/ana@example.com is not a member/);
  });
});

describe("call context (D26)", () => {
  it("asks permissions as the caller, with the credential identity gives for them", async () => {
    const token: StorageCredential = { kind: "google", value: "t0k3n" };
    const { core, isMember } = setup(["ana@example.com"], token);
    await core.admit(ana);
    expect(isMember).toHaveBeenCalledWith({ principal: ana, credential: token });
  });
});

describe("starting a session (F12)", () => {
  it("admits a member and returns their member id and a record with their session key", async () => {
    const { core } = setup(["ana@example.com"]);
    await expect(core.startSession(ana)).resolves.toEqual({ member: "m-ana@example.com", record: { ...ana, session: "a".repeat(64) } });
  });

  it("refuses someone who isn't a member", async () => {
    await expect(setup([]).core.startSession(ana)).rejects.toEqual(refusal("not_a_member"));
  });
});

describe("every request", () => {
  it("returns the principal for a member whose session has the current key", async () => {
    const { core } = setup(["ana@example.com"]);
    const { record } = await core.startSession(ana);
    await expect(core.authenticate(record)).resolves.toEqual(ana);
  });

  it("refuses a session without the key, or with one that has been replaced, without ending sessions (F12)", async () => {
    const { core, revoke, keys } = setup(["ana@example.com"]);
    const { record } = await core.startSession(ana);
    await expect(core.authenticate(ana)).rejects.toEqual(refusal("not_signed_in"));
    await expect(core.authenticate({ ...ana, session: 42 })).rejects.toEqual(refusal("not_signed_in"));
    keys.set("ana@example.com", "b".repeat(64));
    await expect(core.authenticate(record)).rejects.toEqual(refusal("not_signed_in"));
    await expect(core.resume(record)).rejects.toEqual(refusal("not_signed_in"));
    expect(revoke).not.toHaveBeenCalled();
  });

  it("refuses a session record it cannot read", async () => {
    const { core, revoke } = setup(["ana@example.com"]);
    await expect(core.authenticate({ nope: true })).rejects.toEqual(refusal("not_signed_in"));
    await expect(core.authenticate(undefined)).rejects.toBeInstanceOf(Refused);
    expect(revoke).not.toHaveBeenCalled();
  });

  it("ends every session of someone who is no longer a member", async () => {
    const { core, revoke } = setup([]);
    await expect(core.authenticate(ana)).rejects.toEqual(refusal("not_a_member"));
    expect(revoke).toHaveBeenCalledWith(ana);
  });

  it("resume refuses a removed member without ending sessions itself", async () => {
    const { core, revoke } = setup([]);
    await expect(core.resume(ana)).rejects.toEqual(refusal("not_a_member"));
    expect(revoke).not.toHaveBeenCalled();
  });
});

describe("whoami", () => {
  it("reports the email", () => {
    expect(setup([]).core.whoami(ana)).toEqual({ email: "ana@example.com", type: "person" });
  });
});
