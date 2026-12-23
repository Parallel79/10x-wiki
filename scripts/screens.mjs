// The guide's screenshots (D167, docs/DOCS-PLAN.md 3.7): `npm run screens`.
//
// Starts the real Worker under `wrangler dev -c wrangler.screens.jsonc` (the
// fake sign-in, never deployed) with a fresh, empty state, seeds it with
// /__dev/seed and /__dev/skills, connects an AI app as ana, then takes each
// screen in docs/guide/images/screens.json with Playwright and the Chrome
// installed on this computer. Only example.com people and sample pages
// appear: these are screenshots of the app, not mock-ups (D121).
//
// It writes docs/guide/images/<name>-desktop.png and <name>-phone.png.
// Not run in CI: a browser and wrangler dev there are slow and flaky. The
// release step reruns it (docs/RELEASING.md), and scripts/check-docs.mjs
// fails on an image no page uses, or a page image that doesn't exist.
//
//   npm run screens                 every screen
//   npm run screens -- allow members  only these
//   CHROME=/path/to/chrome npm run screens   another browser
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const IMAGES = join(root, "docs/guide/images");
const PORT = Number(process.env.SCREENS_PORT ?? 8797);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const SIZES = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

/** The screens, checked: a name, a path, someone to sign in as, and at least one size. */
export function loadScreens(file = join(IMAGES, "screens.json")) {
  const { screens } = JSON.parse(readFileSync(file, "utf8"));
  const names = new Set();
  for (const s of screens) {
    if (!/^[a-z0-9-]+$/.test(s.name ?? "")) throw new Error(`screens.json: "${s.name}" isn't a name of lowercase letters, digits and hyphens.`);
    if (names.has(s.name)) throw new Error(`screens.json: ${s.name} is listed twice.`);
    names.add(s.name);
    if (!s.path?.startsWith("/")) throw new Error(`screens.json: ${s.name} has no path starting with /.`);
    if (!/^[a-z]+@example\.com$/.test(s.as ?? "")) throw new Error(`screens.json: ${s.name} must sign in as an example.com person.`);
    if (!s.sizes?.length || s.sizes.some((z) => !(z in SIZES))) throw new Error(`screens.json: ${s.name} needs sizes from ${Object.keys(SIZES).join(", ")}.`);
  }
  return screens;
}

/** The image files a screen makes. */
export const imagesOf = (screen) => screen.sizes.map((size) => `images/${screen.name}-${size}.png`);

async function startWrangler() {
  const state = mkdtempSync(join(tmpdir(), "10x-wiki-screens-"));
  const child = spawn("npx", ["wrangler", "dev", "-c", "wrangler.screens.jsonc", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", state], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  const ready = new Promise((resolve, reject) => {
    const seen = (chunk) => {
      log += chunk;
      if (log.includes("Ready on")) resolve();
    };
    child.stdout.on("data", seen);
    child.stderr.on("data", seen);
    child.on("exit", (code) => reject(new Error(`wrangler dev stopped (${code}):\n${log.slice(-2000)}`)));
  });
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error(`wrangler dev didn't start in 120 s:\n${log.slice(-2000)}`)), 120_000));
  await Promise.race([ready, timeout]);
  return {
    stop() {
      child.kill("SIGTERM");
      rmSync(state, { recursive: true, force: true });
    },
  };
}

async function get(path) {
  const res = await fetch(ORIGIN + path);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
}

/** Connects an AI app as `email` through OAuth and the fake sign-in, as an AI app would; returns its access token. */
async function connect(email) {
  const REDIRECT = "https://claude.ai/api/mcp/auth_callback"; // never contacted: the code is read from the Location header
  const jar = new Map();
  const go = async (path, init = {}) => {
    const headers = { ...(init.headers ?? {}) };
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(new URL(path, ORIGIN), { redirect: "manual", ...init, headers });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const i = pair.indexOf("=");
      jar.set(pair.slice(0, i).trim(), pair.slice(i + 1));
    }
    return res;
  };
  const form = (path, body) => go(path, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN } });
  const b64url = (b) => Buffer.from(b).toString("base64url");
  const reg = await go("/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] }) });
  const { client_id } = await reg.json();
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const q = new URLSearchParams({ response_type: "code", client_id, redirect_uri: REDIRECT, state: "s", code_challenge: challenge, code_challenge_method: "S256", scope: "wiki", resource: `${ORIGIN}/mcp` });
  const handle = (await (await go(`/authorize?${q}`)).text()).match(/name="handle" value="([^"]+)"/)?.[1];
  if (!handle) throw new Error("connect: no consent page");
  const toIdp = await form("/authorize", new URLSearchParams({ handle, decision: "approve", scope: "wiki" }));
  const state = new URL(toIdp.headers.get("location")).searchParams.get("state");
  const page = await (await go(`/callback?code=email:${encodeURIComponent(email)}&state=${encodeURIComponent(state)}`)).text();
  const action = page.match(/<form method="post" action="([^"]+)"/)?.[1]?.replace(/&#38;/g, "&");
  if (!action) throw new Error("connect: no reach page");
  const body = new URLSearchParams({ decision: "approve", read: "all" });
  for (const m of page.matchAll(/name="write" value="([^"]+)" checked/g)) body.append("write", m[1].replace(/&#58;/g, ":"));
  const back = await form(action, body);
  // A web address gets our "Connected to" page, which moves on with a refresh (D179).
  const to = back.headers.get("location") ?? /<meta http-equiv="refresh" content="0; url=([^"]+)">/.exec(await back.text())?.[1]?.replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
  if (!to) throw new Error(`connect: no way back to the app (${back.status})`);
  const code = new URL(to).searchParams.get("code");
  const tok = await go("/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id, code_verifier: verifier, resource: `${ORIGIN}/mcp` }) });
  if (tok.status !== 200) throw new Error(`connect: token ${tok.status}`);
  return (await tok.json()).access_token;
}

/** Bundle names to ids, as `email` sees them through MCP. */
async function bundleIds(token) {
  const res = await fetch(`${ORIGIN}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_bundles", arguments: {} } }) });
  const text = await res.text();
  const json = JSON.parse(text.trimStart().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:")).slice(5));
  return Object.fromEntries(json.result.structuredContent.bundles.map((b) => [b.name, b.id]));
}

async function main() {
  const only = new Set(process.argv.slice(2));
  const screens = loadScreens().filter((s) => !only.size || only.has(s.name));
  if (!screens.length) throw new Error(`No screen called ${[...only].join(", ")}.`);
  const wrangler = await startWrangler();
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
  try {
    await get("/__dev/seed");
    await get("/__dev/skills");
    const token = await connect("ana@example.com");
    const fill = { ...(await bundleIds(token)), grant: token.split(":")[1] };
    const filled = (path) => path.replace(/\{([^}]+)\}/g, (_, key) => {
      if (!(key in fill)) throw new Error(`No value for {${key}}.`);
      return encodeURIComponent(fill[key]);
    });
    // One web sign-in per person, reused: Connected apps lists each one.
    const signedIn = new Map();
    const signIn = async (email) => {
      if (!signedIn.has(email)) {
        const context = await browser.newContext({ baseURL: ORIGIN });
        const page = await context.newPage();
        await page.goto("/sign-in/start");
        await page.getByRole("link", { name: email, exact: true }).click();
        await page.waitForLoadState("networkidle");
        signedIn.set(email, await context.storageState());
        await context.close();
      }
      return signedIn.get(email);
    };
    for (const screen of screens) {
      for (const size of screen.sizes) {
        const context = await browser.newContext({ ...SIZES[size], colorScheme: "light", reducedMotion: "reduce", baseURL: ORIGIN, storageState: await signIn(screen.as) });
        const page = await context.newPage();
        await page.goto(filled(screen.path));
        await page.waitForLoadState("networkidle");
        if (screen.click) {
          await page.locator(screen.click).first().click();
          await page.waitForTimeout(300);
        }
        const file = join(IMAGES, `${screen.name}-${size}.png`);
        await page.screenshot({ path: file, animations: "disabled", caret: "hide" });
        console.log(`screens: ${screen.name}-${size}.png`);
        await context.close();
      }
    }
  } finally {
    await browser.close();
    wrangler.stop();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(`screens: ${error.message}`);
    process.exit(1);
  });
}
