/**
 * Change index (spec 6): one Durable Object per bundle, SQLite storage.
 *
 * A cache of the bundle's git history: change records, the pages each
 * touched with their revisions before and after, and source ids for the
 * duplicate check. The repo is the truth. The adapter appends after each
 * push, and before any read it compares the indexed head with the repo's
 * head and catches up (or rebuilds) from the repo. So a Worker that dies
 * between push and append loses nothing.
 *
 * Every method is synchronous inside the object, so appends cannot interleave.
 *
 * INDEX_FORMAT is how the entries were read from git. An index of another
 * format forgets itself when the object starts, and the next read rebuilds
 * it from the repo, as D43 does for search. 2 (D85): trailers only from a
 * commit's last paragraph, and the change kind.
 */
import { DurableObject } from "cloudflare:workers";
import type { ChangeMeta, ChangeQuery, Revision } from "@10x-wiki/interfaces";

export interface IndexedPage {
  readonly path: string;
  readonly before: Revision | null;
  readonly after: Revision | null;
}

export interface IndexEntry {
  /** The commit id. */
  readonly id: string;
  readonly meta: ChangeMeta;
  readonly revertOf: string | null;
  /** Sorted by path. */
  readonly pages: readonly IndexedPage[];
}

/** A record without its bundle id, which the adapter adds. */
export interface IndexedRecord {
  readonly id: string;
  readonly meta: ChangeMeta;
  readonly paths: readonly string[];
  readonly revertOf: string | null;
  readonly revertedBy: string | null;
}

interface Row extends Record<string, SqlStorageValue> {
  seq: number;
  id: string;
  meta: string;
  paths: string;
  revert_of: string | null;
  reverted_by: string | null;
}

export const INDEX_FORMAT = 2;

export class ChangeIndex extends DurableObject<unknown> {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS state (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS changes (
        seq INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        time_ms REAL NOT NULL,
        source_id TEXT,
        revert_of TEXT,
        reverted_by TEXT,
        meta TEXT NOT NULL,
        paths TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS changes_source ON changes (source_id);
      CREATE TABLE IF NOT EXISTS change_pages (
        seq INTEGER NOT NULL,
        path TEXT NOT NULL,
        before TEXT,
        after TEXT,
        PRIMARY KEY (seq, path)
      );
      CREATE INDEX IF NOT EXISTS change_pages_path ON change_pages (path, seq);
    `);
    const format = this.ctx.storage.sql.exec<{ v: string }>("SELECT v FROM state WHERE k = 'format'").toArray()[0]?.v;
    if (format !== String(INDEX_FORMAT)) {
      this.ctx.storage.transactionSync(() => {
        this.ctx.storage.sql.exec("DELETE FROM change_pages; DELETE FROM changes; DELETE FROM state;");
        this.ctx.storage.sql.exec("INSERT INTO state (k, v) VALUES ('format', ?)", String(INDEX_FORMAT));
      });
    }
  }

  /** The newest commit indexed, or null. */
  head(): string | null {
    return (this.ctx.storage.sql.exec<{ v: string }>("SELECT v FROM state WHERE k = 'head'").toArray()[0]?.v as string | undefined) ?? null;
  }

  /**
   * Appends entries, oldest first, if the index still ends at `from`.
   * Returns false (and changes nothing) if someone else moved it first.
   */
  append(from: string | null, entries: IndexEntry[]): boolean {
    const sql = this.ctx.storage.sql;
    return this.ctx.storage.transactionSync(() => {
      if (this.head() !== from) return false;
      for (const e of entries) {
        const t = Date.parse(e.meta.time);
        const seq = sql
          .exec<{ seq: number }>(
            "INSERT INTO changes (id, time_ms, source_id, revert_of, meta, paths) VALUES (?, ?, ?, ?, ?, ?) RETURNING seq",
            e.id,
            Number.isNaN(t) ? 0 : t,
            e.meta.sourceId,
            e.revertOf,
            JSON.stringify(e.meta),
            JSON.stringify(e.pages.map((p) => p.path)),
          )
          .one().seq;
        for (const p of e.pages) sql.exec("INSERT INTO change_pages (seq, path, before, after) VALUES (?, ?, ?, ?)", seq, p.path, p.before, p.after);
        if (e.revertOf) sql.exec("UPDATE changes SET reverted_by = ? WHERE id = ?", e.id, e.revertOf);
      }
      if (entries.length) sql.exec("INSERT INTO state (k, v) VALUES ('head', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", entries.at(-1)!.id);
      return true;
    });
  }

  /** Forgets every change, before a rebuild from the repo. Keeps the format. */
  reset(): void {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec("DELETE FROM change_pages; DELETE FROM changes; DELETE FROM state WHERE k != 'format';");
    });
  }

  list(query: ChangeQuery): { changes: IndexedRecord[]; cursor: string | null } {
    const where: string[] = [];
    const args: SqlStorageValue[] = [];
    if (query.since !== undefined) {
      where.push("time_ms > ?");
      args.push(Date.parse(query.since));
    }
    if (query.sourceId !== undefined) {
      where.push("source_id = ?");
      args.push(query.sourceId);
    }
    const offset = query.cursor ? Number(query.cursor) : 0;
    const limit = query.limit ?? 1000;
    const rows = this.ctx.storage.sql
      .exec<Row>(`SELECT * FROM changes ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY seq LIMIT ? OFFSET ?`, ...args, limit + 1, offset)
      .toArray();
    const more = rows.length > limit;
    return { changes: rows.slice(0, limit).map(record), cursor: more ? String(offset + limit) : null };
  }

  get(id: string): (IndexedRecord & { pages: IndexedPage[] }) | null {
    const row = this.ctx.storage.sql.exec<Row>("SELECT * FROM changes WHERE id = ?", id).toArray()[0];
    if (!row) return null;
    const pages = this.ctx.storage.sql
      .exec<{ path: string; before: string | null; after: string | null }>("SELECT path, before, after FROM change_pages WHERE seq = ? ORDER BY path", row.seq)
      .toArray()
      .map((p) => ({ path: p.path, before: p.before, after: p.after }));
    return { ...record(row), pages };
  }

  /** Of these paths, the ones a change after `id` touched. */
  touchedAfter(id: string, paths: string[]): string[] {
    const seq = this.ctx.storage.sql.exec<{ seq: number }>("SELECT seq FROM changes WHERE id = ?", id).toArray()[0]?.seq;
    if (seq === undefined) return [];
    return paths.filter((p) => this.ctx.storage.sql.exec("SELECT 1 FROM change_pages WHERE path = ? AND seq > ? LIMIT 1", p, seq).toArray().length > 0);
  }
}

function record(row: Row): IndexedRecord {
  return {
    id: row.id,
    meta: JSON.parse(row.meta) as ChangeMeta,
    paths: JSON.parse(row.paths) as string[],
    revertOf: row.revert_of,
    revertedBy: row.reverted_by,
  };
}

