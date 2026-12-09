import { describe, expect, it } from "vitest";
import { bundleActions, isInstallAdmin, ROLE_ACTIONS } from "./actions";

describe("the one table of what each role may do (S6)", () => {
  it.each([
    // role, install role, personal → read, write, removeSource, members
    [null, "member", false, [false, false, false, false]],
    ["viewer", "member", false, [true, false, false, false]],
    ["contributor", "member", false, [true, true, false, false]],
    ["admin", "member", false, [true, true, true, true]],
    // An install admin manages any bundle's members, but reads nothing without a role (D31).
    [null, "admin", false, [false, false, false, true]],
    [null, "admin", true, [false, false, false, true]],
    ["viewer", "admin", false, [true, false, false, true]],
    // A personal bundle's owner is its admin, but can't share it (D37, decision 7).
    ["admin", "member", true, [true, true, true, false]],
  ] as const)("role %s, install %s, personal %s", (role, install, personal, [read, write, removeSource, members]) => {
    expect(bundleActions(role, install, personal)).toEqual({ read, write, removeSource, members, settings: removeSource }); // settings: the bundle's admins, as core's setStaleDays checks
  });

  it("a non-member can do nothing", () => {
    expect(bundleActions(null, null, false)).toEqual({ read: false, write: false, removeSource: false, members: false, settings: false });
    expect(isInstallAdmin(null)).toBe(false);
  });

  it("roles only add actions as they rise", () => {
    expect(ROLE_ACTIONS.viewer.every((a) => ROLE_ACTIONS.contributor.includes(a))).toBe(true);
    expect(ROLE_ACTIONS.contributor.every((a) => ROLE_ACTIONS.admin.includes(a))).toBe(true);
  });
});
