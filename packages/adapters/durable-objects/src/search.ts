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
import type { BundleId, FileNote, IndexedSource, IndexUpdate, NoteSummaries, ReadCounts, Search, SearchHit, SourceHit, SourceIndexUpdate, StorageContext } from "@10x-wiki/interfaces";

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
      CREATE VIRTUAL TABLE IF NOT EXISTS sources USING fts5(title, content, tokenize = 'unicode61 remove_diacritics 2');
      CREATE TABLE IF NOT EXISTS reads (path TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (path, day)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS source_files (path TEXT PRIMARY KEY, id INTEGER NOT NULL UNIQUE, revision TEXT NOT NULL, title TEXT NOT NULL, parts INTEGER NOT NULL, bytes INTEGER NOT NULL, truncated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS summaries (k TEXT PRIMARY KEY, revision TEXT NOT NULL, v TEXT NOT NULL);
    `);
  }

  /**
   * Source passages (RAW-SEARCH.md 6.2). A source's passages have the rowids
   * id * PART_SPAN + part, so one rowid range finds or drops them all; the
   * FTS table never needs a scan by path.
   */
  sourceUpdate(update: { upserts: { path: string; revision: string; title: string; passages: string[]; bytes: number; truncated: boolean }[]; deletes: string[]; replace: boolean; format: number | null }): void {
    const sql = this.ctx.storage.sql;
    this.ctx.storage.transactionSync(() => {
      if (update.replace) {
        sql.exec("DELETE FROM sources");
        sql.exec("DELETE FROM source_files");
        sql.exec("INSERT INTO state (k, v) VALUES ('source_format', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", update.format === null ? null : String(update.format));
      }
      for (const path of [...update.deletes, ...update.upserts.map((u) => u.path)]) {
        const row = sql.exec<{ id: number }>("SELECT id FROM source_files WHERE path = ?", path).toArray()[0];
        if (!row) continue;
        sql.exec("DELETE FROM sources WHERE rowid >= ? AND rowid < ?", row.id * PART_SPAN, (row.id + 1) * PART_SPAN);
        sql.exec("DELETE FROM source_files WHERE path = ?", path);
      }
      for (const u of update.upserts) {
        const id = (sql.exec<{ n: number | null }>("SELECT max(id) AS n FROM source_files").toArray()[0]?.n ?? 0) + 1;
        const parts = u.passages.slice(0, PART_SPAN);
        sql.exec("INSERT INTO source_files (path, id, revision, title, parts, bytes, truncated) VALUES (?, ?, ?, ?, ?, ?, ?)", u.path, id, u.revision, u.title, parts.length, u.bytes, u.truncated || parts.length < u.passages.length ? 1 : 0);
        parts.forEach((p, i) => sql.exec("INSERT INTO sources (rowid, title, content) VALUES (?, ?, ?)", id * PART_SPAN + i, u.title, p));
      }
    });
  }

  sourceFiles(): IndexedSource[] {
    return this.ctx.storage.sql
      .exec<{ path: string; revision: string }>("SELECT path, revision FROM source_files ORDER BY path")
      .toArray()
      .map((r) => ({ path: r.path, revision: r.revision }));
  }

  sourceFormat(): number | null {
    const row = this.ctx.storage.sql.exec<{ v: string | null }>("SELECT v FROM state WHERE k = 'source_format'").toArray()[0];
    return row?.v == null ? null : Number(row.v);
  }

  /**
   * Best passages first, at most perSource from one source. Ranked over the
   * best MAX_RANKED matches without snippets, then snippets for the chosen
   * few only.
   */
  sourceQuery(words: string[], limit: number, perSource: number): (Omit<SourceHit, "bundle"> & { score: number })[] {
    if (words.length === 0) return [];
    const sql = this.ctx.storage.sql;
    const match = words.map((w) => `"${w.replace(/"/g, '""')}"*`).join(" ");
    const ranked = sql.exec<{ r: number; score: number }>("SELECT rowid AS r, bm25(sources, 2.0, 1.0) AS score FROM sources WHERE sources MATCH ? ORDER BY score LIMIT ?", match, MAX_RANKED).toArray();
    const perFile = new Map<number, number>();
    const chosen: { r: number; score: number }[] = [];
    for (const row of ranked) {
      const id = Math.floor(row.r / PART_SPAN);
      const n = perFile.get(id) ?? 0;
      if (n >= perSource) continue;
      perFile.set(id, n + 1);
      chosen.push({ r: row.r, score: row.score });
      if (chosen.length >= limit) break;
    }
    if (chosen.length === 0) return [];
    const marks = chosen.map(() => "?").join(", ");
    const snippets = new Map(
      sql
        .exec<{ r: number; snippet: string }>(`SELECT rowid AS r, snippet(sources, 1, '', '', '…', 48) AS snippet FROM sources WHERE sources MATCH ? AND rowid IN (${marks})`, match, ...chosen.map((c) => c.r))
        .toArray()
        .map((x) => [x.r, x.snippet]),
    );
    const ids = [...perFile.keys()];
    const files = new Map(
      sql
        .exec<{ id: number; path: string; revision: string; title: string; parts: number; bytes: number; truncated: number }>(`SELECT id, path, revision, title, parts, bytes, truncated FROM source_files WHERE id IN (${ids.map(() => "?").join(", ")})`, ...ids)
        .toArray()
        .map((f) => [f.id, f]),
    );
    return chosen.flatMap((c) => {
      const f = files.get(Math.floor(c.r / PART_SPAN));
      if (!f) return [];
      return [{ path: f.path, revision: f.revision, title: f.title, snippet: snippets.get(c.r) ?? "", part: (c.r % PART_SPAN) + 1, parts: f.parts, bytes: f.bytes, truncated: f.truncated === 1, score: c.score }];
    });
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
      // A deleted page's read counts go with it; a replace (rebuild) keeps them (RAW-SEARCH.md 6.10).
      for (const path of update.deletes) sql.exec("DELETE FROM reads WHERE path = ?", path);
      for (const n of update.notes) sql.exec("INSERT INTO notes (path, note) VALUES (?, ?) ON CONFLICT (path) DO UPDATE SET note = excluded.note", n.path, n.note);
      sql.exec("INSERT INTO state (k, v) VALUES ('change', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", update.changeId);
      // Every update moves the notes on: what core worked out from them is out of date (D178).
      sql.exec("INSERT INTO state (k, v) VALUES ('notes_revision', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", String(this.notesRevision() + 1));
      sql.exec("DELETE FROM summaries");
      if (update.replace) sql.exec("INSERT INTO state (k, v) VALUES ('format', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", update.format === null ? null : String(update.format));
    });
  }

  /** One read of a page (RAW-SEARCH.md 6.10): path, day and count only. Rows from before keepFrom are dropped. */
  countRead(path: string, day: string, keepFrom: string): void {
    const sql = this.ctx.storage.sql;
    this.ctx.storage.transactionSync(() => {
      sql.exec("DELETE FROM reads WHERE day < ?", keepFrom);
      sql.exec("INSERT INTO reads (path, day, n) VALUES (?, ?, 1) ON CONFLICT (path, day) DO UPDATE SET n = n + 1", path, day);
    });
  }

  /** Paths read most since sinceDay, most first, then by path. */
  mostRead(sinceDay: string, limit: number): string[] {
    return this.ctx.storage.sql
      .exec<{ path: string }>("SELECT path FROM reads WHERE day >= ? GROUP BY path ORDER BY SUM(n) DESC, path LIMIT ?", sinceDay, Math.max(0, limit))
      .toArray()
      .map((r) => r.path);
  }

  /** Each path's reads since sinceDay, summed, by path (SKILLS-BANK.md 6.8). */
  readCounts(sinceDay: string): { path: string; count: number }[] {
    return this.ctx.storage.sql
      .exec<{ path: string; count: number }>("SELECT path, SUM(n) AS count FROM reads WHERE day >= ? GROUP BY path ORDER BY path", sinceDay)
      .toArray()
      .map((r) => ({ path: r.path, count: Number(r.count) }));
  }

  /** The format of the last rebuild (D43), or null. */
  format(): number | null {
    const row = this.ctx.storage.sql.exec<{ v: string | null }>("SELECT v FROM state WHERE k = 'format'").toArray()[0];
    return row?.v == null ? null : Number(row.v);
  }

  /** How many times the notes have changed; 0 before the first update. */
  private notesRevision(): number {
    const row = this.ctx.storage.sql.exec<{ v: string | null }>("SELECT v FROM state WHERE k = 'notes_revision'").toArray()[0];
    return row?.v == null ? 0 : Number(row.v);
  }

  /** The notes' revision, and what core stored under k at it (D178). */
  summary(k: string): { revision: string; value: string | null } {
    const revision = String(this.notesRevision());
    const row = this.ctx.storage.sql.exec<{ revision: string; v: string }>("SELECT revision, v FROM summaries WHERE k = ?", k).toArray()[0];
    return { revision, value: row && row.revision === revision ? row.v : null };
  }

  /** Keeps v under k, only if the notes are still at revision. */
  setSummary(k: string, revision: string, v: string): boolean {
    if (String(this.notesRevision()) !== revision) return false;
    this.ctx.storage.sql.exec("INSERT INTO summaries (k, revision, v) VALUES (?, ?, ?) ON CONFLICT (k) DO UPDATE SET revision = excluded.revision, v = excluded.v", k, revision, v);
    return true;
  }

  /** Of paths, those with a note, in the order given. */
  noted(paths: string[]): string[] {
    const sql = this.ctx.storage.sql;
    return paths.filter((p) => sql.exec("SELECT 1 FROM notes WHERE path = ?", p).toArray().length > 0);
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

/** Rowids per source: a source has at most this many passages (5 MB in passages of at least 1,000 characters is far fewer). */
const PART_SPAN = 1 << 20;
/** Matching passages ranked per query before the per-source cap is applied. */
const MAX_RANKED = 1000;

/** Words with a letter or digit, at most 20: each becomes a quoted prefix term, so nothing typed is FTS syntax. */
const queryWords = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).slice(0, 20);

export function durableSearch(namespace: DurableObjectNamespace<SearchIndex>): Search {
  const stub = (bundle: BundleId) => namespace.get(namespace.idFromName(bundle));
  return {
    capabilities: { native: false },
    reads: {
      async countRead(bundle, path, day, keepFrom) {
        await stub(bundle).countRead(path, day, keepFrom);
      },
      async mostRead(bundle, sinceDay, limit) {
        const rows = (await stub(bundle).mostRead(sinceDay, limit)) as string[];
        try {
          return [...rows];
        } finally {
          release(rows);
        }
      },
      async counts(bundle, sinceDay) {
        const rows = (await stub(bundle).readCounts(sinceDay)) as { path: string; count: number }[];
        try {
          return rows.map((r) => ({ path: r.path, count: r.count }));
        } finally {
          release(rows);
        }
      },
    } satisfies ReadCounts,
    sources: {
      async index(update: SourceIndexUpdate): Promise<void> {
        await stub(update.bundle).sourceUpdate({
          upserts: update.upserts.map((u) => ({ path: u.path, revision: u.revision, title: u.title, passages: [...u.passages], bytes: u.bytes, truncated: u.truncated })),
          deletes: [...update.deletes],
          replace: update.replace ?? false,
          format: update.replace ? (update.format ?? null) : null,
        });
      },
      async files(bundle: BundleId): Promise<IndexedSource[]> {
        const rows = (await stub(bundle).sourceFiles()) as IndexedSource[];
        try {
          return rows.map((r) => ({ path: r.path, revision: r.revision }));
        } finally {
          release(rows);
        }
      },
      async format(bundle: BundleId): Promise<number | null> {
        return (await stub(bundle).sourceFormat()) as number | null;
      },
      async query(_ctx: StorageContext, text: string, bundles: readonly BundleId[], limit: number, perSource: number): Promise<SourceHit[]> {
        const words = queryWords(text);
        if (words.length === 0) return [];
        const perBundle = await Promise.all(
          [...new Set(bundles)].map(async (bundle) => {
            const hits = (await stub(bundle).sourceQuery(words, limit, perSource)) as (Omit<SourceHit, "bundle"> & { score: number })[];
            try {
              return hits.map((h) => ({ ...h, bundle }));
            } finally {
              release(hits);
            }
          }),
        );
        return perBundle
          .flat()
          .sort((a, b) => a.score - b.score || (a.bundle + a.path < b.bundle + b.path ? -1 : a.bundle + a.path > b.bundle + b.path ? 1 : a.part - b.part))
          .slice(0, limit)
          .map(({ score: _score, ...hit }) => hit);
      },
    },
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
    summaries: {
      async get(bundle, key) {
        const r = (await stub(bundle).summary(key)) as { revision: string; value: string | null };
        try {
          return { revision: r.revision, value: r.value };
        } finally {
          release(r);
        }
      },
      async set(bundle, key, revision, value) {
        return (await stub(bundle).setSummary(key, revision, value)) as boolean;
      },
      async noted(bundle, paths) {
        if (paths.length === 0) return [];
        const rows = (await stub(bundle).noted([...paths])) as string[];
        try {
          return [...rows];
        } finally {
          release(rows);
        }
      },
    } satisfies NoteSummaries,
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
      const words = queryWords(text);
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
