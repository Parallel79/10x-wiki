/**
 * What the web tests of the skills bank share: both adapter sets, a bank to
 * start from, the requests a browser makes, and readers for the pages.
 */
import { env } from "cloudflare:test";
import { MemoryAudit, MemoryCoordination, MemoryPermissions, MemorySearch, MemorySettings, MemoryStorage } from "@10x-wiki/adapter-memory";
import { ArtifactsStorage } from "@10x-wiki/adapter-artifacts";
import { durableCoordination, durableSearch } from "@10x-wiki/adapter-durable-objects";
import { registryAudit, registryPermissions, registrySettings } from "@10x-wiki/adapter-member-registry";
import { createCore, type Core, type Principal } from "@10x-wiki/core";
import { INSTALL, type Identity } from "@10x-wiki/interfaces";
import { handleWeb, zipStream } from "@10x-wiki/surface-web";
import type { Env } from "../env";
import { askingGitOnce } from "./git-objects";

const e = env as Env;
export const ORIGIN = "https://wiki.test";
export const CSRF = "t".repeat(43);
export const person = (name: string): Principal => ({ type: "person", id: `${name}@example.com`, email: `${name}@example.com` });
export const sam = person("sam"); // install admin; makes the bank and is its admin
export const ana = person("ana"); // contributor in the bank
export const bo = person("bo"); // install member, no role in the bank
export const identity = { storageCredential: async () => null } as unknown as Identity;
export const ai = { trigger: "ai" } as const;
export const LONG = 300_000;

export type Make = () => Omit<Parameters<typeof createCore>[0], "version" | "identity">;
export const adapters: [string, Make][] = [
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

export const skillMd = (name: string, body = "# Steps\n\n1. Read the pipeline page.\n") =>
  `---\nname: ${name}\ndescription: "Reviews this week's pipeline. Use when someone asks for a pipeline review."\nmetadata:\n  use_when: "Someone asks for a pipeline review or a forecast check."\n  dont_use_when: "A question about one deal."\n  owner: "ana@example.com"\n---\n\n${body}`;
export const TESTS = "## Do the pipeline review\n\nIt lists the deals at risk.\n\n## How's the forecast?\n\nIt gives the forecast line.\n";

export async function setup(make: Make) {
  const a = make();
  const core: Core = createCore({ version: "t", identity, ...a, now: () => new Date("2026-12-14T10:00:00Z") });
  const ctx = { principal: sam, credential: null };
  await a.permissions.setRole(ctx, INSTALL, sam.email, "admin");
  for (const p of [ana, bo]) await a.permissions.setRole(ctx, INSTALL, p.email, "member");
  return { ...a, core };
}
export async function withBank(make: Make) {
  const s = await setup(make);
  const { bundle } = await s.core.createSkillsBank(sam);
  await s.core.setBundleRole(sam, bundle.id, ana.email, "contributor");
  return { ...s, bank: bundle.id };
}

export async function web(core: Core, who: Principal, path: string, form?: Record<string, string> | [string, string][], upload?: Uint8Array) {
  const body = form ? new URLSearchParams(Array.isArray(form) ? [["csrf", CSRF], ...form] : { csrf: CSRF, ...form }) : null;
  const res = await handleWeb(new Request(new URL(path, ORIGIN), form ? { method: "POST" } : {}), {
    core,
    principal: who,
    csrf: CSRF,
    ...(body ? { form: body } : {}),
    ...(upload ? { upload } : {}),
    version: "t",
    mcpUrl: `${ORIGIN}/mcp`,
  });
  return { status: res.status, html: await res.text(), location: res.headers.get("location") };
}
/** A real zip, as a browser uploads it. */
export async function zipOf(files: Record<string, string>): Promise<Uint8Array> {
  async function* entries() {
    for (const [path, content] of Object.entries(files)) yield { path, content };
  }
  return new Uint8Array(await new Response(zipStream(entries(), new Date("2026-12-14T10:00:00Z"))).arrayBuffer());
}
export const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
export const main = (html: string) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));
/** The hidden revision fields the review screen shows, as the form sends them back. */
export const revisions = (html: string) => [...html.matchAll(/<input type="hidden" name="(rev:[^"]+)" value="([^"]+)">/g)].map((m) => [decode(m[1]!), decode(m[2]!)] as [string, string]);
/** The fields a confirm step sends, without the token `web` adds. */
export const confirmForm = (page: string) => [...page.slice(page.indexOf('class="panel confirm"')).matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1]!, decode(m[2]!)] as [string, string]).filter(([k]) => k !== "csrf");
/** Opens a skill's confirm step and sends its form, as a person does. */
export const press = async (core: Core, who: Principal, name: string, what: "rollback" | "retire") => web(core, who, `/skills/s/${name}`, confirmForm(main((await web(core, who, `/skills/s/${name}?confirm=${what}`)).html)));
export const newSkill = (name: string, extra: Record<string, string> = {}) => ({
  name,
  description: "Reviews this week's pipeline. Use when someone asks for a pipeline review.",
  use_when: "Someone asks for a pipeline review or a forecast check.",
  dont_use_when: "A question about one deal.",
  owner: "ana@example.com",
  reads: "",
  body: "# Steps\n\n1. Read the pipeline page.\n",
  tests: TESTS,
  summary: "New skill",
  mode: "fields",
  kept: '{"top":{},"metadata":{}}',
  ...extra,
});

interface Fields { use: string; about?: string; skills?: string; reads?: string }
export const authoring = (core: Core) => {
  const save = (n: string, o: Fields) =>
    core.saveDraft(ana, {
      name: n,
      files: [
        { path: o.skills === undefined ? "SKILL.md" : "AGENT.md", content: `---\nname: ${n}\ndescription: "${o.about ?? `Does ${n}.`}"\nmetadata:\n  use_when: "${o.use}"\n  dont_use_when: "Anything else."\n  owner: "ana@example.com"\n${o.reads ? `  reads: "${o.reads}"\n` : ""}${o.skills === undefined ? "" : `  skills: "${o.skills}"\n`}---\n\n# Steps\n\n1. Start.\n` },
        { path: "tests.md", content: TESTS },
        ...(n === "quote" ? [{ path: "references/price-list.md", content: "# Prices\n" }] : []),
      ],
    }, ai);
  const approve = async (n: string) => {
    const d = await core.readDraft(sam, n);
    await core.approveSkill(sam, { name: n, reviewed: Object.fromEntries(d.files.map((f) => [f.path, f.revision])), warningsRead: true }, { trigger: "web" });
  };
  return { save, approve };
};
/** A bank with two agents that share a skill, one of them naming a skill that isn't published (a draft of it is open), and a skill on its own. */
export async function library(make: Make) {
  const s = await withBank(make);
  const { save, approve } = authoring(s.core);
  const publish = async (n: string, o: Fields) => {
    await save(n, o);
    await approve(n);
  };
  await publish("quote", { use: "Someone wants a price." });
  await publish("customer-brief", { use: "A call is coming up.", about: "One page on a <b>customer</b>." });
  await publish("minutes", { use: "A meeting ended.", about: "Résumé of a meeting." });
  await publish("sales-desk", { use: "Selling.", skills: "quote, customer-brief", reads: "Sales" });
  await publish("account-lead", { use: "Looking after accounts.", skills: "customer-brief, secret-plan" });
  await save("secret-plan", { use: "Never shown early.", about: "Hush." });
  return s;
}

/** The library's parts, in page order: each card's rows, then the skills on their own or in one list. */
export const parts = (page: string) => {
  const names = (h: string) => [...h.matchAll(/<li class="skill-row"><span class="skill-name">(?:<a href="\/skills\/s\/([^"]+)">\1<\/a>|([^<]+))/g)].map((m) => m[1] ?? `(${m[2]})`);
  const cards = page.split('<section class="agent-card"').slice(1).map((c) => c.slice(0, c.indexOf("</section>")));
  return { cards: Object.fromEntries(cards.map((c) => [/<h2>([^<]+)</.exec(c)![1]!, names(c)])), rest: names(page.slice(page.lastIndexOf('<ul class="skill-rows boxed">'))).filter(() => page.includes('<ul class="skill-rows boxed">')) };
};

/** The links of a page's file list, and the one marked as shown. */
export const filesOf = (page: string) => {
  const nav = page.slice(page.indexOf('<nav class="file-list"'), page.indexOf("</nav>", page.indexOf('<nav class="file-list"')));
  return { links: [...nav.matchAll(/<a href="([^"]+)"/g)].map((m) => decode(m[1]!)), shown: /<a href="[^"]+" aria-current="page">([^<]+)</.exec(nav)?.[1] };
};

export const crumbsOf = (page: string) => page.slice(page.indexOf("<nav"), page.indexOf("</nav>")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

export const factsOf = (page: string) => Object.fromEntries([...page.matchAll(/<dt>([^<]+)<\/dt><dd>(.*?)<\/dd>/gs)].map((m) => [m[1]!, m[2]!.replace(/<[^>]+>/g, "")]));

/** The Review tab in page order: each group's name, and its rows with what an agent's draft waits for or needs. */
export const queue = (page: string) =>
  page.split('<section class="review-group"').slice(1).map((g) => [
    /<h2>([^<]+)</.exec(g)![1]!,
    [...g.matchAll(/<span class="skill-name">([^<]+)<\/span><span class="skill-what">((?:<strong class="waits">[^<]*<\/strong>)*)/g)].map((m) => m[1]! + (m[2] ? ` (${decode(m[2]).replace(/<\/strong><strong[^>]*>/g, "; ").replace(/<[^>]+>/g, "")})` : "")),
  ]);

/** Out of use: each row's name, words and link; null when the section isn't there. */
export const outOfUse = (page: string) => {
  const at = page.indexOf('<section aria-labelledby="out-of-use">');
  if (at < 0) return null;
  const section = page.slice(at, page.indexOf("</section>", at));
  return [...section.matchAll(/<li>(.*?)<\/li>/gs)].map((m) => ({ name: /<strong>([^<]+)/.exec(m[1]!)![1]!, words: decode(m[1]!.replace(/<a .*<\/a>/s, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|")), href: decode(/href="([^"]+)"/.exec(m[1]!)![1]!) }));
};

export const text = (h: string) => decode(h.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
