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
 * /__dev/skills makes the skills bank (sam admin, ana contributor) with
 * two published skills, an agent that uses one, a draft that changes a
 * published skill and a new draft (SK5, D182).
 * /__dev/skills-library makes a fuller bank instead (PAR-102): four agents
 * with their skills, and drafts that belong together. Run /__dev/seed first.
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
    // As Access does (PAR-105): it forgets the person, then says nobody is signed in.
    signOutUrl: ({ state, redirectUri }) => {
      const url = new URL("/__dev/sign-out", redirectUri);
      url.searchParams.set("state", state);
      url.searchParams.set("redirect_uri", redirectUri);
      return url.href;
    },
    signOutAnswer: ({ error }) => (error === "login_required" ? "signed_out" : null),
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
    if (url.pathname === "/__dev/sign-out") return Response.redirect(`${url.origin}/callback?error=login_required&state=${encodeURIComponent(url.searchParams.get("state") ?? "")}`, 302);
    if (url.pathname === "/__dev/seed") return seed(env);
    if (url.pathname === "/__dev/ai-save") return aiSave(env, url);
    if (url.pathname === "/__dev/skills") return skills(env);
    if (url.pathname === "/__dev/skills-library") return skillsLibrary(env);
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

const SALES_LEAD: Sample = { name: "sales-lead", description: "Keeps the week's deals moving.", useWhen: "Someone asks what sales should do next.", dontUseWhen: "Support questions.", reads: "Sales playbook", skills: ["weekly-pipeline-review"], steps: ["Read the pipeline.", "Say what needs a decision."] };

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
  // An agent that uses it, and a skill on its own: the library shows both (D182).
  for (const s of [SALES_LEAD, PUBLISHED.find((x) => x.name === "meeting-notes")!]) {
    await core.saveDraft(ana!, { name: s.name, files: sampleFiles(s) }, ai);
    const draft = await core.readDraft(sam!, s.name);
    await core.approveSkill(sam!, { name: s.name, reviewed: Object.fromEntries(draft.files.map((f) => [f.path, f.revision])), warningsRead: true }, { trigger: "web" });
  }
  // A change to it, waiting for review.
  await core.saveDraft(ana!, { name: "weekly-pipeline-review", files: [{ path: "SKILL.md", content: v1.replace("3. Give the forecast in one line.", "3. Give the forecast in one line, against last week's.") }, { path: "tests.md", content: PIPELINE_TESTS }] }, ai);
  // A change to the agent, so Review has one that waits for a skill below (D186).
  await core.saveDraft(ana!, { name: SALES_LEAD.name, files: sampleFiles({ ...SALES_LEAD, skills: ["weekly-pipeline-review", "forecast-check"] }) }, ai);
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
  return new Response("Skills bank made: two published skills, an agent and two drafts.\n");
}

// ── A fuller skills bank (PAR-102) ────────────────────────────────────────

interface Sample {
  readonly name: string;
  readonly description: string;
  readonly useWhen: string;
  readonly dontUseWhen: string;
  readonly reads?: string;
  /** An agent: the skills it names. Absent for a skill. */
  readonly skills?: readonly string[];
  readonly steps: readonly string[];
  readonly references?: Readonly<Record<string, string>>;
}

const title = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, " ");

/** A sample's files, with two example requests, so the only warnings are the ones a sample is there to show. */
function sampleFiles(s: Sample): { path: string; content: string }[] {
  const meta: [string, string][] = [["use_when", s.useWhen], ["dont_use_when", s.dontUseWhen], ["owner", "ana@example.com"], ...(s.reads ? [["reads", s.reads] as [string, string]] : []), ...(s.skills ? [["skills", s.skills.join(", ")] as [string, string]] : [])];
  const main = `---\nname: ${s.name}\ndescription: ${JSON.stringify(s.description)}\nmetadata:\n${meta.map(([k, v]) => `  ${k}: ${JSON.stringify(v)}\n`).join("")}---\n\n# ${title(s.name)}\n\n${s.steps.map((step, i) => `${i + 1}. ${step}\n`).join("")}`;
  return [
    { path: s.skills ? "AGENT.md" : "SKILL.md", content: main },
    { path: "tests.md", content: `## ${s.useWhen}\n\nIt follows the steps.\n\n## ${s.dontUseWhen}\n\nIt isn't used.\n` },
    ...Object.entries(s.references ?? {}).map(([file, content]) => ({ path: `references/${file}`, content })),
  ];
}

const PRICE_A_DEAL: Sample = { name: "price-a-deal", description: "Prices a deal from the seat count and the term.", useWhen: "A seller wants a quote.", dontUseWhen: "Changing the price list.", reads: "Sales playbook", steps: ["Read the price list.", "Work out the yearly price.", "Show the discount on its own line."] };
/** Named by two published agents and by a draft agent. */
const CUSTOMER_BRIEF: Sample = { name: "customer-brief", description: "One page on a customer before a call.", useWhen: "A call with a customer is coming up.", dontUseWhen: "Writing up a call afterwards.", reads: "Sales playbook", steps: ["Read the customer's page.", "List open promises.", "Give three questions to ask."] };
const BOOK_TRAVEL: Sample = { name: "book-travel", description: "Plans a trip within the travel policy.", useWhen: "Somebody needs flights or a hotel.", dontUseWhen: "Claiming costs back.", reads: "Leadership", steps: ["Read the travel policy.", "Offer two options.", "Ask before booking."] };

const PUBLISHED: readonly Sample[] = [
  PRICE_A_DEAL,
  {
    name: "contract-checklist",
    description: "Checks a customer's contract against our standard terms.",
    useWhen: "A signed or marked-up contract arrives.",
    dontUseWhen: "Writing a contract from nothing.",
    steps: ["Read the whole contract.", "Compare it with references/standard-terms.md.", "Lead with the biggest risk."],
    references: { "standard-terms.md": "# Standard terms\n\n- Payment in 30 days\n- Yearly billing\n- Either side may end it with 60 days' notice\n", "red-flags.md": "# Red flags\n\n- Unlimited liability\n- Automatic price cuts\n" },
  },
  CUSTOMER_BRIEF,
  { name: "renewal-check", description: "Finds accounts whose term ends soon.", useWhen: "Planning which renewals come next.", dontUseWhen: "Pricing the renewal.", reads: "Sales playbook", steps: ["List terms ending in 90 days.", "Mark the ones with no owner."] },
  { name: "quarterly-review", description: "Prepares the slides for an account's quarterly meeting.", useWhen: "An account's quarterly meeting needs slides.", dontUseWhen: "Internal planning.", reads: "Sales playbook", steps: ["Read last quarter's goals.", "Write one slide for each."] },
  BOOK_TRAVEL,
  { name: "expense-report", description: "Turns receipts into an expense report.", useWhen: "Receipts have to be claimed.", dontUseWhen: "Paying a supplier.", steps: ["Read each receipt.", "Group them by trip.", "Flag anything over the limit."] },
  { name: "interview-plan", description: "Writes the questions for a job interview.", useWhen: "A candidate is about to be interviewed.", dontUseWhen: "Deciding who to hire.", steps: ["Read the job description.", "Write five questions."] },
  { name: "onboarding-week", description: "Plans a new colleague's first week.", useWhen: "A new colleague starts soon.", dontUseWhen: "Moving teams.", reads: "Leadership", steps: ["List who they should meet.", "Plan each day."] },
  {
    // A very long description: what makes the table's rows tall today.
    name: "meeting-notes",
    description: "Turns a recording, a transcript or rough notes into clean minutes: decisions first, then action items with an owner and a date, then open questions. Leaves out small talk and anything personal. Asks who was there if the notes don't say, checks names against the people pages, and shows the whole page before it saves anything. Use it straight after a meeting, or to catch up on several from the same week.",
    useWhen: "Minutes or a debrief are wanted from a transcript.",
    dontUseWhen: "Finding an old decision.",
    reads: "Leadership",
    steps: ["Read the transcript.", "List decisions, actions and questions.", "Ask before saving."],
  },
  { name: "deal-desk", description: "Prices deals and checks their terms.", useWhen: "A deal needs a second pair of eyes before it goes out.", dontUseWhen: "Support questions.", reads: "Sales playbook", skills: ["price-a-deal", "contract-checklist", "customer-brief"], steps: ["Ask for the deal.", "Price it, then check the terms."] },
  { name: "account-manager", description: "Looks after customers between the sale and the renewal.", useWhen: "Someone asks how an existing account is doing.", dontUseWhen: "New prospects.", reads: "Sales playbook, Leadership", skills: ["customer-brief", "renewal-check", "quarterly-review"], steps: ["Find the account.", "Say what is due next."] },
  { name: "office-manager", description: "Handles trips and receipts.", useWhen: "Anything about running the office.", dontUseWhen: "Payroll.", skills: ["book-travel", "expense-report"], steps: ["Ask what is needed.", "Use the matching skill."] },
  // Names a skill that isn't published.
  { name: "people-partner", description: "Helps with hiring and first weeks.", useWhen: "Hiring or welcoming people.", dontUseWhen: "Pay and contracts.", reads: "Leadership", skills: ["interview-plan", "onboarding-week", "reference-check"], steps: ["Ask which stage it is.", "Use the matching skill."] },
];

/** Five that belong together (the agent, saved first, names the other four), and two more. */
const DRAFTS: readonly Sample[] = [
  { name: "launch-lead", description: "Runs a product launch from plan to review.", useWhen: "A product launch has to be organised.", dontUseWhen: "Fixing bugs.", reads: "Leadership", skills: ["launch-plan", "launch-message", "customer-brief", "launch-review"], steps: ["Agree the date.", "Plan, announce, then review."] },
  { name: "launch-plan", description: "Writes the dates and owners for a launch.", useWhen: "Dates and owners are missing for a release.", dontUseWhen: "The release is already out.", steps: ["List the work.", "Give each item an owner and a date."] },
  { name: "launch-message", description: "Drafts the announcement.", useWhen: "An announcement has to be written.", dontUseWhen: "Replying to one customer.", steps: ["Say what changed.", "Say who it helps."] },
  { ...CUSTOMER_BRIEF, steps: ["Read the customer's page.", "List open promises.", "Say which launches they asked for.", "Give three questions to ask."] },
  { name: "launch-review", description: "Compares results with the goals two weeks later.", useWhen: "Two weeks have passed since the release.", dontUseWhen: "Planning.", steps: ["Read the goals.", "Say what was met."] },
  { name: "weekly-digest", description: "Sums up the week's changes in one page.", useWhen: "Friday's summary is due.", dontUseWhen: "Monthly reports.", steps: ["List the changes.", "Pick the five that matter."] },
  { ...BOOK_TRAVEL, steps: ["Read the travel policy.", "Offer the cheapest option.", "Ask before booking."] },
];

async function skillsLibrary(env: Env): Promise<Response> {
  const { core } = services(env, options);
  const [sam, ana, bo] = PEOPLE.map((email): Principal => ({ type: "person", id: email, email }));
  if ((await core.listSkills(sam!)).bank) return new Response("Already made.\n");
  const { bundle } = await core.createSkillsBank(sam!);
  await core.setBundleRole(sam!, bundle.id, ana!.email, "contributor");
  const ai = { trigger: "ai" } as const;
  const web = { trigger: "web" } as const;
  const propose = (s: Sample) => core.saveDraft(ana!, { name: s.name, files: sampleFiles(s) }, ai);
  const publish = async (s: Sample) => {
    await propose(s);
    const d = await core.readDraft(sam!, s.name);
    await core.approveSkill(sam!, { name: s.name, reviewed: Object.fromEntries(d.files.map((f) => [f.path, f.revision])), warningsRead: true }, web);
  };
  for (const s of PUBLISHED) await publish(s);
  await publish({ ...PRICE_A_DEAL, steps: [...PRICE_A_DEAL.steps, "Say how long the price holds."] }); // v2
  for (const [name, times] of [["deal-desk", 4], ["price-a-deal", 3], ["customer-brief", 2], ["meeting-notes", 1]] as const) for (let i = 0; i < times; i++) await core.readSkill(bo!, name, undefined, { count: true });
  for (const s of DRAFTS) await propose(s);
  await core.sendBackSkill(sam!, { name: "book-travel", comment: "Keep two options: people need a choice." }, web);
  return new Response(`Skills library made: ${PUBLISHED.length} published, ${DRAFTS.length} drafts.\n`);
}
