/**
 * The Review tab (docs/SKILLS-BANK.md 6.9, PAR-102): every open draft once,
 * grouped by agent, in the order to approve them. Which draft goes where is
 * skills-groups.ts; this reads what that needs and makes the list.
 *
 * It is guidance and blocks nothing: each row opens the draft's review,
 * where core's approval rules apply as before. Only the bank's contributors
 * and admins get here, and core checks that again at each read.
 */
import { Refused, mainFile, readSkillMeta, type DraftView, type SkillList } from "@10x-wiki/core";
import type { Ctx } from "./context";
import { html, skillHref, type Html } from "./html";
import { reviewQueue, type ReviewGroup, type ReviewQueue, type ReviewRow } from "./skills-groups";
import { agentFacts } from "./skills-library";

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** How many drafts are read for their checks: each is several slow storage reads. The rest are listed without them. */
export const CHECKED = 50;

export interface Review {
  readonly queue: ReviewQueue;
  /** Each draft read, by name. Null: it couldn't be read. Absent: past the first CHECKED. */
  readonly read: ReadonlyMap<string, DraftView | null>;
}

/** One draft that can't be read leaves the rest of the page; a sign-in that ended still ends the request. */
const unreadable = (error: unknown): null => {
  if (error instanceof Refused && (error.code === "not_signed_in" || error.code === "not_a_member")) throw error;
  return null;
};

export async function readReview(ctx: Ctx, list: SkillList): Promise<Review> {
  const { core, principal } = ctx.app;
  const drafts = list.drafts ?? [];
  const read = new Map<string, DraftView | null>();
  const readAll = async (names: readonly string[]) => {
    for (let i = 0; i < names.length; i += CHECKED) {
      await Promise.all(names.slice(i, i + CHECKED).map(async (n) => read.set(n, await core.readDraft(principal, n).catch(unreadable))));
    }
  };
  // Every agent's draft first, however many: they decide the order.
  const agents = drafts.filter((d) => d.kind === "agent").map((d) => d.name);
  const open = new Set(drafts.map((d) => d.name));
  const [facts] = await Promise.all([
    agents.length === drafts.length ? new Map() : agentFacts(ctx, { ...list, skills: list.skills.filter((s) => !open.has(s.name)) }),
    readAll(agents),
  ]);
  const drafted = new Map(agents.map((n) => {
    const main = read.get(n)?.files.find((f) => f.path === mainFile("agent"));
    return [n, (main && readSkillMeta(main.content)?.skills) ?? null] as const;
  }));
  const queue = reviewQueue(drafts, list.skills, drafted, facts);
  const skills = queue.groups.flatMap((g) => g.rows).filter((r) => r.draft.kind === "skill").map((r) => r.draft.name);
  await readAll(skills.slice(0, Math.max(0, CHECKED - agents.length)));
  return { queue, read };
}

export function reviewView({ queue, read }: Review, admin: boolean): Html {
  if (!queue.groups.length) return html`<div class="empty"><h2>No open drafts</h2><p>A draft shows here when someone saves one, here or through their AI.</p></div>`;
  let n = 0;
  const groups = queue.groups.map((g) => group(g, g.rows.map((r) => row(r, ++n, read))));
  const how = admin ? "Approve from the top: an agent comes after the skills it needs." : "In the order to approve them: an agent comes after the skills it needs.";
  return html`<p>${how}</p>
${queue.unread.drafts.length ? html`<p class="small">The skills of ${queue.unread.drafts.join(", ")} couldn't be read, so it may come before one it needs. Reload the page to try again, or open its draft.</p>` : ""}
${queue.unread.published.length ? html`<p class="small">The skills of ${queue.unread.published.join(", ")} couldn't be read, so a draft it uses may be under On their own. Reload the page to try again.</p>` : ""}
${groups}
${n > read.size ? html`<p class="small">${plural(n - read.size, "draft")} ${n - read.size === 1 ? "is" : "are"} listed without ${n - read.size === 1 ? "its" : "their"} checks. Open one to see them.</p>` : ""}`;
}

function group(g: ReviewGroup, rows: readonly Html[]): Html {
  const own = g.rows.find((r) => r.draft.kind === "agent")?.draft;
  const chip = g.agent === null ? "" : html`<span class="chip role">${own ? (own.published ? "Agent change" : "New agent") : "Agent"}</span>`;
  const progress = !g.progress ? "" : g.progress.of ? `${g.progress.published} of ${plural(g.progress.of, "skill")} published` : "Names no skills";
  const title = g.agent ?? "On their own";
  return html`<section class="review-group" aria-label="${title}"><header><h2>${title}</h2>${chip}${progress ? html`<span class="review-progress">${progress}</span>` : ""}</header><ol>${rows}</ol></section>`;
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function row({ draft: d, waits, needs }: ReviewRow, n: number, read: Review["read"]): Html {
  const v = read.get(d.name);
  const checks = v ? [v.errors.length ? plural(v.errors.length, "error") : "no errors", ...(v.warnings.length ? [plural(v.warnings.length, "warning")] : [])] : v === null ? ["its checks couldn't be read"] : [];
  const state = [d.published ? `changes a published ${d.kind}` : `new ${d.kind}`, ...(d.sentBack ? ["sent back"] : []), ...checks, ...(v?.writers.length ? [`by ${v.writers.join(", ")}`] : [])];
  return html`<li class="review-row${waits.length ? " waiting" : ""}"><span class="skill-name">${n} · ${d.name}</span><span class="skill-what">${waits.length ? html`<strong class="waits">Waits for ${waits.join(", ")}</strong>` : ""}${needs.length ? html`<strong class="waits">Needs ${needs.join(", ")}: not published, and no draft</strong>` : ""}<span>${sentence(state.join(" · "))}</span></span><a class="btn ghost" href="${skillHref(d.name, "/draft")}">Review<span class="sr-only"> ${d.name}</span></a></li>`;
}
