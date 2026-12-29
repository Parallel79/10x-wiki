/**
 * What the skills bank's tests through core share: both adapter sets, an
 * install with a bank, and skills, agents and archives to put in it.
 */
import { env } from "cloudflare:test";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { CATALOG, Refused, createCore, type Core, type Principal, type RestoreArchive, type SkillFile } from "@10x-wiki/core";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { createMcpServer } from "@10x-wiki/surface-mcp";
import { INSTALL, type Audit, type Identity, type Permissions, type Reach, type Search, type Settings, type Storage } from "@10x-wiki/interfaces";
import type { Env } from "../env";
import { askingGitOnce } from "./git-objects";

const e = env as Env;
export const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
export const sam = person("sam"); // install admin; makes the bank and is its first admin
export const ana = person("ana"); // contributor in the bank
export const cy = person("cy"); // another contributor
export const bo = person("bo"); // install member, no role in the bank
export const ivy = person("ivy"); // install admin, no role in the bank (D31)
export const zed = person("zed"); // not a member
export const ai = { trigger: "ai" } as const;
export const web = { trigger: "web" } as const;
export const identity = { storageCredential: async () => null } as unknown as Identity;
export const reached = (p: Principal, reach: Reach): Principal => ({ ...p, reach });

export type Adapters = () => { storage: Storage; permissions: Permissions; audit: Audit; settings: Settings; search: Search; coordination: ReturnType<typeof durableCoordination> | MemoryCoordination };
export const adapters: [string, Adapters][] = [
  ["memory", () => ({ storage: new MemoryStorage(), permissions: new MemoryPermissions(), audit: new MemoryAudit(), settings: new MemorySettings(), search: new MemorySearch(), coordination: new MemoryCoordination() })],
  [
    "artifacts + durable objects + member registry",
    () => ({
      storage: new ArtifactsStorage({ artifacts: askingGitOnce(e.ARTIFACTS), changes: e.CHANGES }),
      permissions: registryPermissions(e.MEMBERS, ""),
      audit: registryAudit(e.MEMBERS),
      settings: registrySettings(e.MEMBERS),
      search: durableSearch(e.SEARCH),
      coordination: durableCoordination(e.LOCKS),
    }),
  ],
];

export const SECRET = "DRAFT-ONLY-TEXT-41c9"; // in drafts only: must never reach a viewer
export const skillMd = (name: string, o: { owner?: string; body?: string } = {}) =>
  `---
name: ${name}
description: "Reviews this week's pipeline. Use when someone asks for a pipeline review."
metadata:
  use_when: "Someone asks for a pipeline review or a forecast check."
  dont_use_when: "A question about one deal."
  owner: "${o.owner ?? "ana@example.com"}"
---

${o.body ?? `# ${name}\n\n1. Read the pipeline page.\n`}`;
export const files = (name: string, o: { owner?: string; body?: string } = {}): SkillFile[] => [{ path: "SKILL.md", content: skillMd(name, o) }];

/** An agent (SK6): AGENT.md, the same frontmatter, and the skills it uses. */
export const agentMd = (name: string, o: { skills?: string; body?: string } = {}) =>
  `---
name: ${name}
description: "Runs the deal desk: prices a deal and checks it against the playbook. Use when someone asks for a deal review."
metadata:
  use_when: "Someone asks the deal desk to review or price a deal."
  dont_use_when: "The weekly pipeline review."
  owner: "ana@example.com"
  skills: "${o.skills ?? "pipeline"}"
---

${o.body ?? `# ${name}\n\nYou are the deal desk. Use the pipeline skill first.\n`}`;
export const agentFiles = (name: string, o: { skills?: string; body?: string } = {}): SkillFile[] => [{ path: "AGENT.md", content: agentMd(name, o) }];

/** The Artifacts simulator takes about a second a change; these tests make dozens. */
export const LONG = 300_000;

let run = 0;
export async function install(make: Adapters) {
  const a = make();
  const core = createCore({ version: "t", identity, ...a, now: () => new Date("2026-12-14T10:00:00Z") });
  const ctx = { principal: sam, credential: null };
  const suffix = `${++run}-${Math.random().toString(36).slice(2, 6)}`; // repos outlive a test on the simulator
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  await a.permissions.setRole(ctx, INSTALL, ivy.email, "admin");
  for (const who of [ana, cy, bo]) await a.permissions.setRole(ctx, INSTALL, who.email, "member");
  const ops = (await core.createBundle(sam, { name: `Ops ${suffix}`, description: "Day-to-day running.", audience: "Staff", firstAdmin: sam.email })).bundle.id;
  await core.save(sam, { bundle: ops, summary: "save: rota", changes: [{ path: "memory/rota.md", content: "---\ntype: reference\ntitle: Rota\ndescription: Who works when.\n---\n\n# Rota\n" }] }, web);
  const { bundle } = await core.createSkillsBank(sam);
  const bank = bundle.id;
  await core.setBundleRole(sam, bank, ana.email, "contributor");
  await core.setBundleRole(sam, bank, cy.email, "contributor");
  /** A publish as SK2 makes it: skills/<name>/ written in a change of kind "publish". */
  const publish = async (name: string, content = skillMd(name)) => {
    const sctx = { principal: sam, credential: null };
    const existing = await a.storage.read(sctx, bank, `skills/${name}/SKILL.md`);
    const catalog = await a.storage.read(sctx, bank, CATALOG);
    return a.storage.applyChange(sctx, bank, {
      edits: [{ path: `skills/${name}/SKILL.md`, content, baseRevision: existing?.revision ?? null }, ...(catalog ? [{ path: CATALOG, delete: true as const, baseRevision: catalog.revision }] : [])],
      meta: { actor: sam.id, onBehalfOf: null, trigger: "web", time: "2026-12-14T10:00:00.000Z", sourceId: null, summary: `publish ${name}`, kind: "publish" },
    }, LONG);
  };
  const file = async (path: string) => (await a.storage.read(ctx, bank, path))?.content ?? null;
  return { ...a, core, ctx, ops, bank, bundle, publish, file, suffix };
}

/** What an admin opened in the review screen: every draft file's revision. */
export async function reviewed(core: Core, name: string, who: Principal = sam): Promise<Record<string, string>> {
  return Object.fromEntries((await core.readDraft(who, name)).files.map((f) => [f.path, f.revision]));
}
export async function approve(core: Core, name: string, who: Principal = sam) {
  return core.approveSkill(who, { name, reviewed: await reviewed(core, name, who), warningsRead: true }, web);
}
/** A draft, then its approval: one published version. */
export async function publishVia(core: Core, name: string, body?: string) {
  const open = (await core.listSkills(ana)).drafts?.find((d) => d.name === name);
  await core.saveDraft(ana, { name, files: files(name, body ? { body } : {}), draftRevision: open?.draftRevision ?? null }, ai);
  return approve(core, name);
}
/** A skill as an admin's page shows it now: what Roll back and Retire send (D190). */
export async function asSeen(core: Core, name: string) {
  return { name, change: (await core.skillHistory(sam, name))[0]?.change ?? "none" };
}
/** A download, as plain files a restore reads. */
export async function downloaded(core: Core, who: Principal): Promise<RestoreArchive> {
  const files: Record<string, string> = {};
  for await (const f of (await core.downloadEverything(who)).entries) files[f.path] = f.content;
  return { files: Object.entries(files).map(([path, text]) => ({ path, size: new TextEncoder().encode(text).length })), text: async (p) => files[p]! };
}

/** A zip as a restore or an import reads it. */
export function archive(files: Record<string, string>): RestoreArchive {
  return { files: Object.entries(files).map(([path, text]) => ({ path, size: new TextEncoder().encode(text).length })), text: async (p) => files[p]! };
}

/** A tool call through the real MCP server, as an AI app makes it (SK4). */
export type ToolResult = { content: { text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
export function mcp(core: Core, who: Principal) {
  const h = createMcpHandler(() => createMcpServer({ version: "t", title: "10x Wiki", productName: "10x Wiki", sourceUrl: "https://example.com/source", core, principal: who }));
  let id = 0;
  const rpc = async (method: string, params: unknown) => {
    const res = await h.fetch(new Request("http://localhost/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) }));
    const text = await res.text();
    return JSON.parse(text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5)).result;
  };
  return {
    call: async (name: string, args: Record<string, unknown> = {}) => (await rpc("tools/call", { name, arguments: args })) as ToolResult,
    tools: async () => (await rpc("tools/list", {})).tools as { name: string; annotations?: { readOnlyHint?: boolean }; outputSchema?: unknown }[],
  };
}

export async function refusal(p: Promise<unknown>): Promise<Refused> {
  try {
    await p;
  } catch (error) {
    if (error instanceof Refused) return error;
    throw error;
  }
  throw new Error("expected a refusal");
}
