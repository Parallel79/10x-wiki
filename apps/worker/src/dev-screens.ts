/**
 * DEV ONLY. Never deployed. A local entry for taking screenshots of the web
 * app under `wrangler dev -c wrangler.screens.jsonc`.
 *
 * It is the real Worker (OAuth server, session cookie, form checks, core,
 * the local Artifacts simulator and Durable Objects) with one change: the
 * identity provider is a fake that lets you pick who to sign in as. It
 * answers only on localhost, and its config turns off workers.dev and
 * preview URLs. src/index.ts (the deploy entry) never imports it, and a
 * script test (scripts/test/dev-screens.test.ts) keeps it that way.
 *
 * /__dev/seed fills the install with sample people, a bundle and pages.
 * /__dev/ai-save?b=<bundle>&p=<path> saves that page as the AI would (as
 * bo, through core's write path), to show a clash with a web edit (A9).
 * /__dev/skills makes the skills bank (sam admin, ana contributor) with a
 * published skill, a draft that changes it and a new draft (SK5).
 */
import { IdentityError, type Identity, type Principal } from "@10x-wiki/interfaces";
import { escape } from "@10x-wiki/surface-web";
import type { Env } from "./env";
import { ASSET_VERSION } from "./assets.generated";
import { GUIDE_INDEX } from "./guide.generated";
import { BUILD_TREE } from "./build-info.generated";
import { createWorker, services, type HostOptions } from "./worker";
import { VERSION } from "./version";

export { MemberRegistry } from "@10x-wiki/adapter-member-registry";
export { ChangeIndex } from "@10x-wiki/adapter-artifacts";
export { BundleLock, DeviceLimit, SearchIndex } from "@10x-wiki/adapter-durable-objects";

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);
const PEOPLE = ["sam", "ana", "bo", "cy", "dan"].map((n) => `${n}@example.com`);

function devIdentity(endSessions: (p: Principal) => Promise<number>): Identity {
  return {
    provider: "dev",
    signInUrl: ({ state, redirectUri }) => {
      const url = new URL("/__dev/sign-in", redirectUri);
      url.searchParams.set("state", state);
      url.searchParams.set("redirect_uri", redirectUri);
      return url.href;
    },
    async completeSignIn({ code }) {
      const email = code.replace(/^email:/, "").toLowerCase();
      if (!email.includes("@")) throw new IdentityError("invalid_token", "The sign-in could not be verified.");
      return { type: "person", id: email, email };
    },
    principal(record) {
      const r = record as Principal | undefined;
      return r?.type === "person" && r.id === r.email ? r : null;
    },
    revoke: endSessions,
    storageCredential: async () => null,
  };
}

const options: HostOptions = { version: VERSION, tree: BUILD_TREE, assetVersion: ASSET_VERSION, guideIndex: GUIDE_INDEX, identity: (_env, endSessions) => devIdentity(endSessions) };
const worker = createWorker(options);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!LOCAL.has(url.hostname)) return new Response("Not found", { status: 404 });
    if (url.pathname === "/__dev/sign-in") return chooser(url);
    if (url.pathname === "/__dev/seed") return seed(env);
    if (url.pathname === "/__dev/ai-save") return aiSave(env, url);
    if (url.pathname === "/__dev/skills") return skills(env);
    return worker.fetch!(request as Parameters<NonNullable<typeof worker.fetch>>[0], env, ctx);
  },
} satisfies ExportedHandler<Env>;

function chooser(url: URL): Response {
  const back = new URL(url.searchParams.get("redirect_uri") ?? "/", url);
  if (back.origin !== url.origin) return new Response("Bad redirect", { status: 400 });
  const links = PEOPLE.map((email) => {
    const to = new URL(back);
    to.searchParams.set("code", `email:${email}`);
    to.searchParams.set("state", url.searchParams.get("state") ?? "");
    return `<li><a href="${escape(to.href)}">${escape(email)}</a></li>`;
  }).join("");
  return new Response(`<!doctype html><meta charset="utf-8"><title>Dev sign-in</title><h1>Dev sign-in (local only)</h1><ul>${links}</ul>`, {
    headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'" },
  });
}

const PRICING = `---
type: decision
title: "Pricing for the pilot"
description: 'What we charge pilot customers, and why.'
sources:
  - raw/2026-12-04-board-call.md
origin: sync
generated: { by: "/sync", at: "2026-12-04" }
---

## Tiers

We charge **per seat**, billed yearly. Small teams get the *Team* tier.

| Tier | Price | Seats |
|---|---:|---|
| Team | $40 | up to 20 |
| Company | $32 | 21 and up |

## Why

The board preferred seats over usage ([board call](../raw/2026-12-04-board-call.md)). See [the pricing memo][memo] and https://example.com/benchmarks.

- Simple to explain
- Predictable for finance
  - Annual contracts only

[memo]: https://example.com/memo
`;

const ONBOARDING = `---
type: process
title: Onboarding a pilot customer
description: The steps from signed contract to first sync.
sources:
  - session:2026-12-03
origin: save
generated: { by: "/save", at: "2026-12-03" }
---

1. Create their install.
2. Invite the admin and copy them the sign-in link.
3. Book a 30-minute first-sync call.

> Keep the first call short. People remember the first win.
`;

async function seed(env: Env): Promise<Response> {
  const { core } = services(env, options);
  const [sam, ana, bo, cy, dan] = PEOPLE.map((email): Principal => ({ type: "person", id: email, email }));
  await core.admit(sam!); // INSTALL_ADMINS bootstraps the first install admin on admit
  const have = new Set((await core.installMembers(sam!)).map((m) => m.email));
  for (const p of [ana, bo, cy, dan]) if (!have.has(p!.email)) await core.invite(sam!, { email: p!.email, installRole: "member" });
  const existing = (await core.allBundles(sam!)).find((o) => o.bundle.name === "Leadership");
  if (existing) return new Response("Already seeded.\n");
  const { bundle } = await core.createBundle(sam!, { name: "Leadership", description: "Decisions the leadership team has made, and why.", audience: "The leadership team", firstAdmin: ana!.email });
  await core.setBundleRole(ana!, bundle.id, bo!.email, "contributor");
  await core.setBundleRole(ana!, bundle.id, cy!.email, "viewer");
  await core.save(
    ana!,
    {
      bundle: bundle.id,
      summary: "sync: Board call, 4 December",
      sourceId: "doc:board-call",
      changes: [
        { path: "raw/2026-12-04-board-call.md", content: "Board call transcript (sample).\n", baseRevision: null },
        { path: "memory/pricing.md", content: PRICING, baseRevision: null },
      ],
    },
    { trigger: "ai" },
  );
  await core.save(bo!, { bundle: bundle.id, summary: "save: Onboarding steps", changes: [{ path: "memory/onboarding.md", content: ONBOARDING, baseRevision: null }] }, { trigger: "ai" });
  // Pages in folders, so the left panel's tree has levels to open (UI-SPEC 2.2).
  const FOLDERS: Record<string, string> = {
    "memory/people/ana-ruiz.md": "Ana Ruiz",
    "memory/people/bo-chen.md": "Bo Chen",
    "memory/people/cy-okafor.md": "Cy Okafor",
    "memory/projects/atlas/launch-plan.md": "Atlas launch plan",
    "memory/projects/atlas/risks.md": "Atlas risks",
    "memory/projects/atlas/budget/q1.md": "Atlas budget, first quarter",
    "memory/projects/harbor.md": "Harbor migration",
    "memory/decisions/seat-pricing.md": "Seat pricing",
    "memory/decisions/hiring-freeze.md": "Hiring freeze",
  };
  await core.save(
    ana!,
    {
      bundle: bundle.id,
      summary: "save: People, projects and decisions",
      changes: Object.entries(FOLDERS).map(([path, title]) => ({
        path,
        content: `---\ntype: note\ntitle: "${title}"\ndescription: "Sample page: ${title}."\nsources:\n  - session:2026-12-04\norigin: save\ngenerated: { by: "/save", at: "2026-12-04" }\n---\n\n${title}.\n`,
        baseRevision: null,
      })),
    },
    { trigger: "ai" },
  );
  // Something for the Health tab to find (health-check H3): broken links, one with a safe fix, an orphan, a missing source.
  const page = (title: string, body: string, sources = "  - session:2026-12-04") =>
    `---\ntype: note\ntitle: "${title}"\ndescription: "Sample page: ${title}."\nsources:\n${sources}\norigin: save\ngenerated: { by: "/save", at: "2026-12-04" }\n---\n\n${body}\n`;
  await core.save(
    ana!,
    {
      bundle: bundle.id,
      summary: "save: Handbook and travel",
      changes: [
        { path: "memory/handbook.md", content: page("Leadership handbook", "Start with [[Pricing for the pilot]], the [[onboarding]] steps and the [travel policy](decisions/travel-policy.md)."), baseRevision: null },
        { path: "memory/decisions/travel.md", content: page("Travel", "Economy for flights under six hours.", "  - raw/2026-11-02-travel-memo.md"), baseRevision: null },
      ],
    },
    { trigger: "ai" },
  );
  const sales = await core.createBundle(sam!, { name: "Sales playbook", description: "How we sell.", audience: "Sales", firstAdmin: bo!.email });
  await core.setBundleRole(bo!, sales.bundle.id, ana!.email, "viewer");
  for (const p of [sam, ana, bo, cy, dan]) await core.listBundles(p!); // makes each personal bundle
  return new Response(`Seeded. Sign in at /sign-in as one of: ${PEOPLE.join(", ")}\n`);
}

async function aiSave(env: Env, url: URL): Promise<Response> {
  const { core } = services(env, options);
  const bo: Principal = { type: "person", id: "bo@example.com", email: "bo@example.com" };
  const bundle = url.searchParams.get("b") ?? "";
  const path = url.searchParams.get("p") ?? "";
  const { content, revision } = await core.read(bo, bundle, path);
  const next = content.replace(/\n*$/, "\n\nThe AI added this line from a later call.\n");
  const saved = await core.save(bo, { bundle, summary: "sync: Follow-up call", changes: [{ path, content: next, baseRevision: revision }] }, { trigger: "ai" });
  return new Response(`Saved as the AI: ${saved.changeId}\n`);
}

const skillFile = (name: string, description: string, useWhen: string, dontUseWhen: string, body: string) =>
  `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\nmetadata:\n  use_when: ${JSON.stringify(useWhen)}\n  dont_use_when: ${JSON.stringify(dontUseWhen)}\n  owner: "ana@example.com"\n  reads: "Sales playbook"\n---\n\n${body}`;
const PIPELINE_TESTS = "## Do the weekly pipeline review\n\nIt lists the deals at risk and the forecast line.\n\n## How's the pipeline looking?\n\nIt runs the review and asks before saving.\n";

async function skills(env: Env): Promise<Response> {
  const { core } = services(env, options);
  const [sam, ana] = PEOPLE.map((email): Principal => ({ type: "person", id: email, email }));
  if ((await core.listSkills(sam!)).bank) return new Response("Already made.\n");
  const { bundle } = await core.createSkillsBank(sam!);
  await core.setBundleRole(sam!, bundle.id, ana!.email, "contributor");
  const ai = { trigger: "ai" } as const;
  const v1 = skillFile(
    "weekly-pipeline-review",
    "Reviews this week's sales pipeline: deals at risk, the forecast, next steps. Use when someone asks for the pipeline review.",
    "Someone asks for the weekly pipeline review, how the pipeline looks, or a forecast check.",
    "A question about one deal, or about pricing.",
    "# Weekly pipeline review\n\n1. Read the pipeline page in Sales playbook.\n2. List the deals at risk: no next step, or a close date that slipped.\n3. Give the forecast in one line.\n4. Ask before saving the review.\n",
  );
  await core.saveDraft(ana!, { name: "weekly-pipeline-review", files: [{ path: "SKILL.md", content: v1 }, { path: "tests.md", content: PIPELINE_TESTS }] }, ai);
  const d = await core.readDraft(sam!, "weekly-pipeline-review");
  await core.approveSkill(sam!, { name: "weekly-pipeline-review", reviewed: Object.fromEntries(d.files.map((f) => [f.path, f.revision])), warningsRead: true }, { trigger: "web" });
  await core.readSkill(ana!, "weekly-pipeline-review", "SKILL.md", { count: true });
  // A change to it, waiting for review.
  await core.saveDraft(ana!, { name: "weekly-pipeline-review", files: [{ path: "SKILL.md", content: v1.replace("3. Give the forecast in one line.", "3. Give the forecast in one line, against last week's.") }, { path: "tests.md", content: PIPELINE_TESTS }] }, ai);
  // A new skill that overlaps it: a warning to read.
  await core.saveDraft(
    ana!,
    {
      name: "forecast-check",
      files: [
        {
          path: "SKILL.md",
          content: skillFile("forecast-check", "Checks this quarter's forecast against the pipeline. Use when someone asks for a forecast check.", "Someone asks for a forecast check, or how the pipeline looks.", "The weekly pipeline review.", "# Forecast check\n\n1. Read the forecast page.\n2. Compare it with the pipeline.\n"),
        },
      ],
    },
    ai,
  );
  return new Response("Skills bank made: one published skill, two drafts.\n");
}
