/**
 * The guide's screenshots (D167): scripts/screens.mjs checks screens.json
 * before it starts a browser.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs script, no types
import { imagesOf, loadScreens } from "../screens.mjs";

const file = (screens: unknown[]) => {
  const path = join(mkdtempSync(join(tmpdir(), "screens-")), "screens.json");
  writeFileSync(path, JSON.stringify({ screens }));
  return path;
};
const good = { name: "allow", as: "ana@example.com", path: "/account/connections", sizes: ["desktop"] };

describe("screens.json (D167)", () => {
  it("loads the guide's own list: about 15 screens, signed in as example.com people only", () => {
    const screens = loadScreens();
    expect(screens.length).toBeGreaterThanOrEqual(10);
    for (const s of screens) expect(s.as).toMatch(/@example\.com$/);
  });

  it("names each screen's images", () => {
    expect(imagesOf({ ...good, sizes: ["desktop", "phone"] })).toEqual(["images/allow-desktop.png", "images/allow-phone.png"]);
  });

  it.each([
    ["a name with capitals", { ...good, name: "Allow" }, "isn't a name"],
    ["a name twice", null, "listed twice"],
    ["a path without /", { ...good, path: "account" }, "no path starting with /"],
    ["a real person", { ...good, as: "someone@company.com" }, "example.com person"],
    ["an unknown size", { ...good, sizes: ["tablet"] }, "needs sizes"],
  ])("refuses %s", (_name, screen, message) => {
    expect(() => loadScreens(file(screen ? [screen] : [good, good]))).toThrow(message);
  });
});
