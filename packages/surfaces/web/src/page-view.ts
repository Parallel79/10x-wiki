/**
 * A wiki page, read or edited in place (UI-SPEC 2.3): the same page at
 * /b/<bundle>/<path> and at /b/<bundle>/edit/<path>; the second starts in
 * edit mode. The editor and its form are in the page only for those core's
 * role table lets write, and only then is editor.js loaded (answer 4).
 */
import { INDEX, isPage, LOG, readFrontmatter, splitPage, titleOf, type BundleSummary } from "@10x-wiki/core";
import { actionsFor, indexOf, pagesIn, type Ctx } from "./context";
import * as forms from "./forms";
import { trusted } from "./html";
import { renderMarkdown } from "./markdown";
import { page } from "./respond";
import * as views from "./views";

/** Pages people edit: wiki pages, not the generated index and log. */
export const editablePage = (path: string) => isPage(path) && path !== INDEX && path !== LOG;

export async function renderPage(
  ctx: Ctx,
  b: BundleSummary,
  path: string,
  current: { readonly content: string; readonly revision: string },
  opts: { readonly editing: boolean; readonly done?: views.Banner | null },
): Promise<Response> {
  const { content } = current;
  const fm = readFrontmatter(content);
  const { title, description } = titleOf(path, content);
  const cites = fm && Array.isArray(fm.data.sources) && fm.data.sources.some((s) => typeof s === "string" && s.startsWith("memory/"));
  const index = await indexOf(ctx, b.id);
  const titles = cites ? new Map([...(index ?? [])].map(([p, e]) => [p, e.title])) : new Map<string, string>();
  const body = trusted(renderMarkdown(fm ? fm.body : content, { bundle: b.id, path, title, pages: pagesIn(index) })); // sanitised
  const can = actionsFor(ctx, b);
  // A page without a details block can't be edited here (the edit route says why).
  const parts = can.write && editablePage(path) ? splitPage(content) : null;
  const edit = parts
    ? forms.inPlace({ bundle: b.id, path, title, description: description ?? "", body: parts.body, baseRevision: current.revision, csrf: ctx.app.csrf, editing: opts.editing })
    : null;
  const frame = edit ? { ...ctx.frame, scripts: ["editor"] as const } : ctx.frame;
  return page(200, opts.editing ? `Edit ${title}` : title, views.pageView(b, path, { title, description, data: fm?.data ?? null, unread: fm?.unread ?? [] }, body, titles, can, opts.done, edit), frame);
}
