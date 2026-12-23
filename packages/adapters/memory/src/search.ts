/** In-memory Search: word matching, no stemming. Stands in for our own index. */
import type { BundleId, FileNote, IndexedSource, IndexUpdate, NoteSummaries, ReadCounts, Search, SearchHit, SourceHit, SourceIndexUpdate, SourceSearch, SourceUpsert, StorageContext } from "@10x-wiki/interfaces";

/** Read counts of one bundle, keyed "path\nday". */
type MemoryReads = Map<string, number>;

interface Doc {
  title: string;
  content: string;
}

export class MemorySearch implements Search {
  readonly capabilities = { native: false };
  private docs = new Map<BundleId, Map<string, Doc>>();
  private formats = new Map<BundleId, number | null>();
  private notesBy = new Map<BundleId, Map<string, string>>();
  /** Per bundle: how many times its notes changed, and what core stored at that revision (D178). */
  private revisions = new Map<BundleId, number>();
  private summaryBy = new Map<BundleId, Map<string, { revision: string; value: string }>>();
  readonly summaries: NoteSummaries = {
    get: async (bundle, key) => {
      const revision = String(this.revisions.get(bundle) ?? 0);
      const kept = this.summaryBy.get(bundle)?.get(key);
      return { revision, value: kept && kept.revision === revision ? kept.value : null };
    },
    set: async (bundle, key, revision, value) => {
      if (String(this.revisions.get(bundle) ?? 0) !== revision) return false;
      this.summaryBy.set(bundle, (this.summaryBy.get(bundle) ?? new Map()).set(key, { revision, value }));
      return true;
    },
    noted: async (bundle, paths) => paths.filter((p) => this.notesBy.get(bundle)?.has(p) ?? false),
  };
  readonly sources: SourceSearch = new MemorySources();
  private readsBy = new Map<BundleId, MemoryReads>();
  readonly reads: ReadCounts = {
    countRead: async (bundle, path, day, keepFrom) => {
      const rows = this.readsBy.get(bundle) ?? new Map<string, number>();
      for (const k of rows.keys()) if (k.slice(k.indexOf("\n") + 1) < keepFrom) rows.delete(k);
      const key = `${path}\n${day}`;
      rows.set(key, (rows.get(key) ?? 0) + 1);
      this.readsBy.set(bundle, rows);
    },
    mostRead: async (bundle, sinceDay, limit) => {
      const totals = new Map<string, number>();
      for (const [k, n] of this.readsBy.get(bundle) ?? []) {
        const i = k.indexOf("\n");
        if (k.slice(i + 1) >= sinceDay) totals.set(k.slice(0, i), (totals.get(k.slice(0, i)) ?? 0) + n);
      }
      return [...totals].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, Math.max(0, limit)).map(([path]) => path);
    },
    counts: async (bundle, sinceDay) => {
      const totals = new Map<string, number>();
      for (const [k, n] of this.readsBy.get(bundle) ?? []) {
        const i = k.indexOf("\n");
        if (k.slice(i + 1) >= sinceDay) totals.set(k.slice(0, i), (totals.get(k.slice(0, i)) ?? 0) + n);
      }
      return [...totals].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([path, count]) => ({ path, count }));
    },
  };

  /** For tests (RS16): every row kept, as path, day and count. */
  readRows(bundle: BundleId): { path: string; day: string; n: number }[] {
    return [...(this.readsBy.get(bundle) ?? [])].map(([k, n]) => ({ path: k.slice(0, k.indexOf("\n")), day: k.slice(k.indexOf("\n") + 1), n })).sort((a, b) => (a.path + a.day < b.path + b.day ? -1 : 1));
  }

  async index(update: IndexUpdate): Promise<void> {
    const docs = update.replace ? new Map<string, Doc>() : new Map(this.docs.get(update.bundle) ?? []);
    for (const path of update.deletes) docs.delete(path);
    const reads = this.readsBy.get(update.bundle);
    if (reads) for (const k of reads.keys()) if (update.deletes.includes(k.slice(0, k.indexOf("\n")))) reads.delete(k);
    for (const u of update.upserts) docs.set(u.path, { title: u.title, content: u.content });
    this.docs.set(update.bundle, docs);
    const notes = update.replace ? new Map<string, string>() : new Map(this.notesBy.get(update.bundle) ?? []);
    for (const path of update.deletes) notes.delete(path);
    for (const n of update.notes ?? []) notes.set(n.path, n.note);
    this.notesBy.set(update.bundle, notes);
    this.revisions.set(update.bundle, (this.revisions.get(update.bundle) ?? 0) + 1);
    this.summaryBy.delete(update.bundle);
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

/**
 * Source passages (RAW-SEARCH.md 6.2), matched as the Durable Object's FTS5
 * table matches them: words are runs of letters and digits, case and accents
 * ignored, each query word a phrase that must start at a word, and every
 * word within one passage. Nothing in a query is syntax.
 */
type Entry = SourceUpsert & { readonly norm: string[] };

class MemorySources implements SourceSearch {
  private by = new Map<BundleId, Map<string, Entry>>();
  private formats = new Map<BundleId, number | null>();

  async index(update: SourceIndexUpdate): Promise<void> {
    const files: Map<string, Entry> = update.replace ? new Map() : new Map(this.by.get(update.bundle) ?? []);
    for (const path of update.deletes) files.delete(path);
    for (const u of update.upserts) files.set(u.path, { ...u, passages: [...u.passages], norm: u.passages.map((p) => ` ${tokens(`${u.title} ${p}`).join(" ")} `) });
    this.by.set(update.bundle, files);
    if (update.replace) this.formats.set(update.bundle, update.format ?? null);
  }

  async files(bundle: BundleId): Promise<IndexedSource[]> {
    return [...(this.by.get(bundle) ?? new Map<string, Entry>()).values()].map((f) => ({ path: f.path, revision: f.revision })).sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  async format(bundle: BundleId): Promise<number | null> {
    return this.formats.get(bundle) ?? null;
  }

  async query(_ctx: StorageContext, text: string, bundles: readonly BundleId[], limit: number, perSource: number): Promise<SourceHit[]> {
    const phrases = text.split(/\s+/).map((w) => tokens(w).join(" ")).filter(Boolean).slice(0, 20);
    if (phrases.length === 0) return [];
    const hits: (SourceHit & { score: number })[] = [];
    for (const bundle of new Set(bundles)) {
      for (const f of (this.by.get(bundle) ?? new Map<string, Entry>()).values()) {
        const found: (SourceHit & { score: number })[] = [];
        f.norm.forEach((norm, i) => {
          if (!phrases.every((p) => norm.includes(` ${p}`))) return;
          const score = phrases.reduce((n, p) => n + norm.split(` ${p}`).length - 1, 0);
          found.push({ bundle, path: f.path, revision: f.revision, title: f.title, snippet: snippet(f.passages[i]!, phrases), part: i + 1, parts: f.passages.length, bytes: f.bytes, truncated: f.truncated, score });
        });
        hits.push(...found.sort((a, b) => b.score - a.score || a.part - b.part).slice(0, perSource));
      }
    }
    return hits
      .sort((a, b) => b.score - a.score || (a.bundle + a.path < b.bundle + b.path ? -1 : a.bundle + a.path > b.bundle + b.path ? 1 : a.part - b.part))
      .slice(0, limit)
      .map(({ score: _score, ...hit }) => hit);
  }
}

/** Runs of letters and digits, lower case, without accents. */
const tokens = (s: string): string[] => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
