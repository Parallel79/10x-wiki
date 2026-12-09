/**
 * Our own search index (spec 2.2, 6): one Durable Object per bundle, SQLite
 * full-text search (FTS5). Core rebuilds it from the repo with `replace`, so
 * losing it loses nothing.
 *
 * Each index also keeps the format core built its text with (D43), so core
 * can rebuild an index made by an older version.
 *
 * A query names its bundles; each is asked separately, so a bundle the
 * caller may not read is never even opened. Words match whole words or word
 * starts ("price" finds "pricing"), case and accents ignored.
 */
import { DurableObject } from "cloudflare:workers";
import type { BundleId, FileNote, IndexUpdate, Search, SearchHit, StorageContext } from "@10x-wiki/interfaces";

interface Hit {
  path: string;
  title: string;
  snippet: string;
  score: number;
}

export class SearchIndex extends DurableObject<unknown> {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS pages USING fts5(path UNINDEXED, title, content, tokenize = 'unicode61 remove_diacritics 2');
      CREATE TABLE IF NOT EXISTS state (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS notes (path TEXT PRIMARY KEY, note TEXT NOT NULL);
    `);
  }

  update(update: { changeId: string | null; upserts: { path: string; title: string; content: string }[]; deletes: string[]; notes: FileNote[]; replace: boolean; format: number | null }): void {
    const sql = this.ctx.storage.sql;
    this.ctx.storage.transactionSync(() => {
      if (update.replace) {
        sql.exec("DELETE FROM pages");
        sql.exec("DELETE FROM notes");
      }
      for (const path of [...update.deletes, ...update.upserts.map((u) => u.path)]) sql.exec("DELETE FROM pages WHERE path = ?", path);
      for (const u of update.upserts) sql.exec("INSERT INTO pages (path, title, content) VALUES (?, ?, ?)", u.path, u.title, u.content);
      for (const path of update.deletes) sql.exec("DELETE FROM notes WHERE path = ?", path);
      for (const n of update.notes) sql.exec("INSERT INTO notes (path, note) VALUES (?, ?) ON CONFLICT (path) DO UPDATE SET note = excluded.note", n.path, n.note);
      sql.exec("INSERT INTO state (k, v) VALUES ('change', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", update.changeId);
      if (update.replace) sql.exec("INSERT INTO state (k, v) VALUES ('format', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", update.format === null ? null : String(update.format));
    });
  }

  /** The format of the last rebuild (D43), or null. */
  format(): number | null {
    const row = this.ctx.storage.sql.exec<{ v: string | null }>("SELECT v FROM state WHERE k = 'format'").toArray()[0];
    return row?.v == null ? null : Number(row.v);
  }

  /** Every note, by path (D103). */
  notes(): FileNote[] {
    return this.ctx.storage.sql
      .exec<{ path: string; note: string }>("SELECT path, note FROM notes ORDER BY path")
      .toArray()
      .map((r) => ({ path: r.path, note: r.note }));
  }

  query(words: string[], limit: number): Hit[] {
    if (words.length === 0) return [];
    // Each word is a quoted prefix term, so nothing in it is FTS syntax.
    const match = words.map((w) => `"${w.replace(/"/g, '""')}"*`).join(" ");
    return this.ctx.storage.sql
      .exec<Hit & Record<string, SqlStorageValue>>(
        `SELECT path, title, snippet(pages, 2, '', '', '…', 24) AS snippet, bm25(pages, 0, 5.0, 1.0) AS score
         FROM pages WHERE pages MATCH ? ORDER BY score LIMIT ?`,
        match,
        limit,
      )
      .toArray()
      .map((r) => ({ path: r.path, title: r.title, snippet: r.snippet, score: r.score }));
  }
}

export function durableSearch(namespace: DurableObjectNamespace<SearchIndex>): Search {
  const stub = (bundle: BundleId) => namespace.get(namespace.idFromName(bundle));
  return {
    capabilities: { native: false },
    async index(update: IndexUpdate): Promise<void> {
      await stub(update.bundle).update({
        changeId: update.changeId,
        upserts: update.upserts.map((u) => ({ ...u })),
        deletes: [...update.deletes],
        notes: (update.notes ?? []).map((n) => ({ path: n.path, note: n.note })),
        replace: update.replace ?? false,
        format: update.replace ? (update.format ?? null) : null,
      });
    },
    async format(bundle: BundleId): Promise<number | null> {
      return (await stub(bundle).format()) as number | null;
    },
    async notes(_ctx: StorageContext, bundle: BundleId): Promise<FileNote[]> {
      const rows = (await stub(bundle).notes()) as FileNote[];
      try {
        return rows.map((r) => ({ path: r.path, note: r.note }));
      } finally {
        release(rows);
      }
    },
    async query(_ctx: StorageContext, text: string, bundles: readonly BundleId[], limit = 20): Promise<SearchHit[]> {
      // Words with no letter or digit have nothing to match (and would be an empty FTS phrase).
      const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).slice(0, 20);
      if (words.length === 0) return [];
      const perBundle = await Promise.all(
        [...new Set(bundles)].map(async (bundle) => {
          const hits = (await stub(bundle).query(words, limit)) as Hit[];
          try {
            return hits.map((h) => ({ path: h.path, title: h.title, snippet: h.snippet, score: h.score, bundle }));
          } finally {
            release(hits);
          }
        }),
      );
      return perBundle
        .flat()
        .sort((a, b) => a.score - b.score || (a.bundle + a.path < b.bundle + b.path ? -1 : 1))
        .slice(0, limit)
        .map(({ bundle, path, title, snippet }) => ({ bundle, path, title, snippet }));
    },
  };
}

/** A Durable Object's RPC result holds resources until disposed; plain copies are kept instead. */
function release(value: unknown): void {
  const dispose = (Symbol as unknown as { dispose?: symbol }).dispose;
  if (dispose && value && typeof value === "object") (value as Record<symbol, (() => void) | undefined>)[dispose]?.();
}
