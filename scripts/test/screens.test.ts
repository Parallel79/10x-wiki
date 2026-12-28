/**
 * The guide's screenshots (D167): scripts/screens.mjs checks screens.json
 * before it starts a browser.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs script, no types
import { get, imagesOf, isFilled, loadScreens, loadSeed, options } from "../screens.mjs";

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
    ["scripts off written as text", { ...good, js: "off" }, "must be true or false"],
  ])("refuses %s", (_name, screen, message) => {
    expect(() => loadScreens(file(screen ? [screen] : [good, good]))).toThrow(message);
  });
});

describe("a list of its own (PAR-102)", () => {
  const list = (content: unknown) => {
    const path = join(mkdtempSync(join(tmpdir(), "screens-")), "screens.json");
    writeFileSync(path, JSON.stringify(content));
    return path;
  };

  it("with no options, takes the guide's list, seed and folder", () => {
    const o = options(["allow", "members"]);
    expect(o.file).toMatch(/docs\/guide\/images\/screens\.json$/);
    expect(o.out).toMatch(/docs\/guide\/images$/);
    expect([...o.only]).toEqual(["allow", "members"]);
    expect(loadSeed()).toEqual(["/__dev/seed", "/__dev/skills"]);
  });

  it("needs its own folder too, so it never writes over the guide's images", () => {
    expect(options(["--screens", "a.json", "--out", "b", "allow"]).out).toMatch(/\/b$/);
    expect(() => options(["--screens", "a.json"])).toThrow("together");
    expect(() => options(["--out", "b"])).toThrow("together");
    expect(() => options(["--state", "c"])).toThrow("start from an empty install");
    expect(() => options(["--screens", "a.json", "--out", "docs/guide/images"])).toThrow("can't be the guide's images folder");
  });

  it("seeds only from the dev entry's addresses", () => {
    expect(loadSeed(list({ seed: ["/__dev/seed", "/__dev/skills-library"], screens: [] }))).toEqual(["/__dev/seed", "/__dev/skills-library"]);
    for (const seed of [[], ["/admin/people"], "/__dev/seed"]) expect(() => loadSeed(list({ seed, screens: [] }))).toThrow("must list /__dev/ addresses");
  });

  it("reuses a kept install only when the same seed finished", () => {
    const state = mkdtempSync(join(tmpdir(), "screens-state-"));
    const seed = ["/__dev/seed"];
    expect(isFilled(join(state, "new"), seed)).toBe(false);
    expect(isFilled(state, seed)).toBe(false);
    writeFileSync(join(state, "v3"), "");
    expect(() => isFilled(state, seed)).toThrow("only part filled");
    writeFileSync(join(state, "filled.json"), JSON.stringify(seed));
    expect(isFilled(state, seed)).toBe(true);
    expect(() => isFilled(state, ["/__dev/skills"])).toThrow("another seed");
  });

  it("stops with the seed's own message when it fails", async () => {
    const server = createServer((req, res) => res.writeHead(req.url === "/ok" ? 200 : 500).end("no bank"));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      await expect(get("/ok", origin)).resolves.toBeUndefined();
      await expect(get("/bad", origin)).rejects.toThrow("/bad: 500 no bank");
    } finally {
      server.close();
    }
  });
});
