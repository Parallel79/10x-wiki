/**
 * The hand-off page, as a real server on 127.0.0.1: the token goes from a
 * browser form into the CLI's memory, and nowhere else. Refused from
 * another site, another Host, or with a bad body. Also the Secret wrapper.
 */
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { serveHandoff, type HandoffSpec } from "./handoff";
import { containsSecret, Secret } from "./secret";

const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789ABCD";

const spec = (o: Partial<HandoffSpec> = {}): HandoffSpec => ({
  title: "Install 10x Wiki",
  intro: ["Make a token."],
  fields: [
    { kind: "token", name: "token", label: "Paste the token", link: "https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=x", linkLabel: "Make the token" },
    { kind: "check", name: "cost", label: "I accept the cost." },
  ],
  submit: "Go",
  ...o,
});

function post(url: string, body: string, headers: Record<string, string> = {}) {
  const u = new URL(url);
  return fetch(url, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", origin: u.origin, ...headers } });
}

describe("hand-off page", () => {
  it("listens on 127.0.0.1 at a random 128-bit path, with strict headers and no scripts", async () => {
    const s = await serveHandoff(spec());
    try {
      expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}$/);
      const res = await fetch(s.url);
      const html = await res.text();
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
      expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
      expect(html).not.toContain("<script");
      expect(html).toContain('name="token" type="password"');
      expect(html).toContain("permissionGroupKeys=x");
      expect(html).toContain("Never paste the token into a chat");
      expect((await fetch(new URL("/other", s.url))).status).toBe(404);
    } finally {
      s.close();
    }
  });

  it("refuses another site's form, another Host, and a body that isn't a form", async () => {
    const s = await serveHandoff(spec());
    try {
      expect((await post(s.url, `token=${TOKEN}&cost=yes`, { origin: "https://evil.example" })).status).toBe(403);
      expect((await post(s.url, "{}", { "content-type": "application/json" })).status).toBe(415);
      const port = new URL(s.url).port;
      const { request } = await import("node:http");
      const status = await new Promise<number>((resolve) => {
        const r = request({ host: "127.0.0.1", port, path: new URL(s.url).pathname, method: "GET", headers: { host: `evil.example:${port}` } }, (res) => resolve(res.statusCode ?? 0));
        r.end();
      });
      expect(status).toBe(421);
    } finally {
      s.close();
    }
  });

  it("takes the token into memory as a Secret, never echoes it, and closes", async () => {
    const s = await serveHandoff(spec());
    const missing = await post(s.url, `token=${TOKEN}`);
    expect(missing.status).toBe(400);
    expect(await missing.text()).not.toContain(TOKEN);
    const ok = await post(s.url, `token=${TOKEN}&cost=yes`);
    const html = await ok.text();
    expect(ok.status).toBe(200);
    expect(html).toContain("Got it");
    expect(html).not.toContain(TOKEN);
    const got = await s.answers;
    expect(got["token"]).toBeInstanceOf(Secret);
    expect((got["token"] as Secret).reveal()).toBe(TOKEN);
    expect(got["cost"]).toBe("yes");
    await new Promise((r) => setTimeout(r, 300));
    await expect(fetch(s.url)).rejects.toThrow(); // closed
  });

  it("a refused token goes back to the form with the reason, not the token", async () => {
    let tries = 0;
    const s = await serveHandoff(spec({ validate: async () => (++tries === 1 ? "Cloudflare didn't accept the token." : null) }));
    const first = await post(s.url, `token=${TOKEN}&cost=yes`);
    const html = await first.text();
    expect(first.status).toBe(400);
    expect(html).toContain("Cloudflare didn&#39;t accept the token.".replace("&#39;", "'"));
    expect(html).not.toContain(TOKEN);
    expect((await post(s.url, `token=${TOKEN}&cost=yes`)).status).toBe(200);
    expect(((await s.answers)["token"] as Secret).reveal()).toBe(TOKEN);
  });

  it("a typed confirmation must match exactly", async () => {
    const s = await serveHandoff(spec({ fields: [{ kind: "typed", name: "confirm", label: "Type the name", mustEqual: "10x-wiki" }] }));
    expect((await post(s.url, "confirm=10x-wik")).status).toBe(400);
    expect((await post(s.url, "confirm=10x-wiki")).status).toBe(200);
    expect((await s.answers)["confirm"]).toBe("10x-wiki");
  });

  it("gives up after its time limit", async () => {
    const s = await serveHandoff(spec(), { timeoutMs: 50 });
    await expect(s.answers).rejects.toThrow("Nobody used the page for 30 minutes");
  });
});

describe("Secret", () => {
  it("prints as [hidden] every way it can be turned into text", () => {
    const s = new Secret(TOKEN);
    expect(String(s)).toBe("[hidden]");
    expect(`${s}`).toBe("[hidden]");
    expect(JSON.stringify({ s })).toBe('{"s":"[hidden]"}');
    expect(inspect({ s })).not.toContain(TOKEN);
    expect(Object.keys(s)).toEqual([]);
    expect(s.reveal()).toBe(TOKEN);
    expect(containsSecret(`x${TOKEN}y`, [s])).toBe(true);
    expect(containsSecret("nothing here", [s])).toBe(false);
  });
});
