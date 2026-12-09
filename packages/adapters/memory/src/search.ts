/** In-memory Search: word matching, no stemming. Stands in for our own index. */
import type { BundleId, FileNote, IndexUpdate, Search, SearchHit, StorageContext } from "@10x-wiki/interfaces";

interface Doc {
  title: string;
  content: string;
}

export class MemorySearch implements Search {
  readonly capabilities = { native: false };
  private docs = new Map<BundleId, Map<string, Doc>>();
  private formats = new Map<BundleId, number | null>();
  private notesBy = new Map<BundleId, Map<string, string>>();

  async index(update: IndexUpdate): Promise<void> {
    const docs = update.replace ? new Map<string, Doc>() : new Map(this.docs.get(update.bundle) ?? []);
    for (const path of update.deletes) docs.delete(path);
    for (const u of update.upserts) docs.set(u.path, { title: u.title, content: u.content });
    this.docs.set(update.bundle, docs);
    const notes = update.replace ? new Map<string, string>() : new Map(this.notesBy.get(update.bundle) ?? []);
    for (const path of update.deletes) notes.delete(path);
    for (const n of update.notes ?? []) notes.set(n.path, n.note);
    this.notesBy.set(update.bundle, notes);
    if (update.replace) this.formats.set(update.bundle, update.format ?? null);
  }

  async format(bundle: BundleId): Promise<number | null> {
    return this.formats.get(bundle) ?? null;
  }

  async notes(_ctx: StorageContext, bundle: BundleId): Promise<FileNote[]> {
    return [...(this.notesBy.get(bundle) ?? [])].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, note]) => ({ path, note }));
  }

  async query(_ctx: StorageContext, text: string, bundles: readonly BundleId[], limit = 20): Promise<SearchHit[]> {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const hits: (SearchHit & { score: number })[] = [];
    for (const bundle of new Set(bundles)) {
      for (const [path, doc] of this.docs.get(bundle) ?? []) {
        const title = doc.title.toLowerCase();
        const content = doc.content.toLowerCase();
        if (!words.every((w) => title.includes(w) || content.includes(w))) continue;
        const score = words.reduce((s, w) => s + (title.includes(w) ? 3 : 0) + content.split(w).length - 1, 0);
        hits.push({ bundle, path, title: doc.title, snippet: snippet(doc.content, words), score });
      }
    }
    return hits
      .sort((a, b) => b.score - a.score || (a.bundle + a.path < b.bundle + b.path ? -1 : 1))
      .slice(0, limit)
      .map(({ score: _score, ...hit }) => hit);
  }
}

function snippet(content: string, words: string[]): string {
  const lower = content.toLowerCase();
  const at = Math.max(0, Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0), content.length));
  const start = Math.max(0, at - 60);
  const end = Math.min(content.length, at + 100);
  return (start > 0 ? "…" : "") + content.slice(start, end).replace(/\s+/g, " ").trim() + (end < content.length ? "…" : "");
}
