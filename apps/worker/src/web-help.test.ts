/**
 * The app's links to the user guide (D163, docs/archive/DOCS-PLAN.md 3.6): Help in
 * the account menu and the shortcuts list, Help in the footer of every
 * signed-out page, and Learn more on each screen, each to the guide page
 * about it. scripts/check-docs.mjs checks that every target exists; this
 * checks each link is on its screen.
 */
import { env, createExecutionContext, reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { createCore, type Core, type Principal } from "@10x-wiki/core";
import { INSTALL, type Identity } from "@10x-wiki/interfaces";
import { handleWeb, helpHref, type HelpTopic } from "@10x-wiki/surface-web";
import type { Env } from "./env";
import { refusalPage } from "./pages";
import { createWorker } from "./worker";

const e = env as Env;
const ORIGIN = "https://wiki.test";
const CSRF = "t".repeat(43);
const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
const sam = person("sam"); // install admin, admin of the bank and the skills bank
const ana = person("ana"); // install member, contributor in the skills bank
const ai = { trigger: "ai" } as const;
const identity = { storageCredential: async () => null } as unknown as Identity;

const SKILL = `---\nname: pipeline\ndescription: "Reviews this week's pipeline. Use when someone asks for a pipeline review."\nmetadata:\n  use_when: "Someone asks for a pipeline review."\n  dont_use_when: "A question about one deal."\n  owner: "ana@example.com"\n---\n\n# Steps\n\n1. Read the pipeline page.\n`;
const TESTS = "## Do the pipeline review\n\nIt lists the deals at risk.\n\n## How's the forecast?\n\nIt gives the forecast line.\n";

async function install() {
  const storage = new MemoryStorage();
  const permissions = new MemoryPermissions();
  const core: Core = createCore({ version: "t", identity, storage, permissions, audit: new MemoryAudit(), settings: new MemorySettings(), search: new MemorySearch(), coordination: new MemoryCoordination() });
  const ctx = { principal: sam, credential: null };
  await permissions.setRole(ctx, INSTALL, sam.email, "admin");
  await permissions.setRole(ctx, INSTALL, ana.email, "member");
  const { bundle } = await core.createBundle(sam, { name: "Leadership", description: "Decisions.", audience: "Leaders", firstAdmin: sam.email });
  const { bundle: bank } = await core.createSkillsBank(sam);
  await core.setBundleRole(sam, bank.id, ana.email, "contributor");
  await core.saveDraft(ana, { name: "pipeline", files: [{ path: "SKILL.md", content: SKILL }, { path: "tests.md", content: TESTS }] }, ai);
  return { core, b: bundle.id };
}

async function web(core: Core, who: Principal, path: string) {
  const res = await handleWeb(new Request(new URL(path, ORIGIN)), { core, principal: who, csrf: CSRF, version: "t", mcpUrl: `${ORIGIN}/mcp` });
  return { status: res.status, html: await res.text() };
}

/** The link to a topic's guide page, as a screen carries it. */
const link = (topic: HelpTopic) => `href="${helpHref(topic)}" data-help="${topic}"`;

describe("Help, in the shell (D163)", () => {
  it("is in the account menu and the shortcuts list on every signed-in page, to the guide's home", async () => {
    const { core } = await install();
    const { html } = await web(core, ana, "/");
    const menu = html.slice(html.indexOf('<div class="account-menu">'), html.indexOf("</details>"));
    expect(menu).toContain(`<a ${link("home")}>`);
    expect(menu).toContain(">Help</a>");
    const keys = html.slice(html.indexOf('<dialog class="dialog" id="keys"'), html.indexOf("</dialog>"));
    expect(keys).toContain(`<a ${link("home")}>user guide</a>`);
    expect(helpHref("home")).toBe("/docs/");
  });
});

describe("Learn more, on each screen (D163)", () => {
  it.each<[string, HelpTopic, Principal, (b: string) => string]>([
    ["Connected apps", "connectedApps", ana, () => "/account/connections"],
    ["a memory bank's history", "history", sam, (b) => `/b/${b}/history`],
    ["a memory bank's members", "members", sam, (b) => `/b/${b}/members`],
    ["Undo, its confirm step", "undo", sam, (b) => `/b/${b}/undo/nope`],
    ["a memory bank's Health tab", "bankHealth", sam, (b) => `/b/${b}/health`],
    ["Admin → People", "people", sam, () => "/admin/people"],
    ["Admin → memory banks", "banks", sam, () => "/admin/bundles"],
    ["Create a memory bank", "banks", sam, () => "/admin/bundles/new"],
    ["Admin → Audit log", "auditLog", sam, () => "/admin/audit"],
    ["Admin → Settings", "settings", sam, () => "/admin/settings"],
    ["Admin → Settings, the AI apps that may connect", "allowedApps", sam, () => "/admin/settings"],
    ["Admin → Health", "installHealth", sam, () => "/admin/health"],
    ["Admin → Download", "download", sam, () => "/admin/download"],
    ["Restore", "restore", sam, () => "/admin/restore"],
    ["Skills", "skills", ana, () => "/skills"],
    ["Skills, read only", "skills", sam, () => "/skills"],
    ["a new skill", "writeSkill", ana, () => "/skills/new"],
    ["a draft's review", "reviewSkill", sam, () => "/skills/s/pipeline/draft"],
    ["Import a pack", "importSkills", ana, () => "/skills/import"],
  ])("%s", async (_screen, topic, who, path) => {
    const { core, b } = await install();
    const { status, html } = await web(core, who, path(b));
    expect(status).toBe(200);
    const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
    expect(main).toContain(`<a class="learn-more" ${link(topic)}>`);
  });

  it("on a refusal whose fix is in Troubleshooting", async () => {
    const { core } = await install();
    const { status, html } = await web(core, ana, "/b/nope");
    expect(status).toBe(403);
    expect(html).toContain(link("readingAndAccess"));
  });
});

describe("Help, on signed-out pages (D163)", () => {
  const worker = createWorker({ version: "test", tree: "abc123", identity: () => identity });
  const call = (path: string) => worker.fetch!(new Request(new URL(path, ORIGIN), { redirect: "manual" }) as Request<unknown, IncomingRequestCfProperties>, e, createExecutionContext());
  beforeEach(async () => {
    await reset();
  });

  it("the sign-in page's footer opens Sign in and out", async () => {
    const html = await (await call("/sign-in")).text();
    const foot = html.slice(html.indexOf('<footer class="foot">'));
    expect(foot).toContain(`<a ${link("signIn")}>Help</a>`);
    // The card fills the window, so the footer is below the fold: the card links too.
    expect(html.slice(0, html.indexOf("</main>"))).toContain(`<a class="learn-more" ${link("signIn")}>`);
  });

  it("the signed-out page's footer opens Sign in and out", async () => {
    const html = await (await call("/signed-out")).text();
    expect(html.slice(html.indexOf('<footer class="foot">'))).toContain(`<a ${link("signIn")}>Help</a>`);
  });

  it("/setup's footer opens Set up sign-in", async () => {
    const html = await (await call("/setup")).text();
    expect(html.slice(html.indexOf('<footer class="foot">'))).toContain(`<a ${link("setUpSignIn")}>Help</a>`);
  });

  it("an AI app's connection pages open Connecting your AI", async () => {
    const look = { licence: { markLead: "10x", markRest: "Wiki", productName: "10x Wiki", editionName: "10x Wiki Community Edition", copyright: "©", licenseId: "AGPL-3.0-only", licenseUrl: "https://x.test/L", noticeUrl: "https://x.test/N", sourceUrl: "https://x.test/S", commercialUrl: "https://x.test/C" }, version: "v" };
    const html = await refusalPage("App not allowed", "No.", look).text();
    expect(html).toContain(`<a href="${helpHref("connectingYourAi")}">Help</a>`);
  });
});
