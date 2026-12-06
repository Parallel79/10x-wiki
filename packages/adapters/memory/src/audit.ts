/** In-memory Audit (spec 2.3 rule 7). Entries kept in order; listed newest first. */
import type { Audit, AuditEntry, AuditPage, AuditQuery, CallContext, NewAuditEntry } from "@10x-wiki/interfaces";

export class MemoryAudit implements Audit {
  private entries: AuditEntry[] = [];
  private counter = 0;

  async record(ctx: CallContext, entry: NewAuditEntry): Promise<AuditEntry> {
    const stored: AuditEntry = { ...entry, id: `a${(++this.counter).toString(36)}`, actor: ctx.principal.email };
    this.entries.push(stored);
    return { ...stored };
  }

  async list(_ctx: CallContext, query: AuditQuery = {}): Promise<AuditPage> {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const wanted = query.actions ? new Set(query.actions) : null;
    // The cursor is the position to continue below (newest first).
    let i = query.cursor !== undefined ? Number(query.cursor) : this.entries.length;
    const entries: AuditEntry[] = [];
    while (i > 0 && entries.length < limit) {
      const e = this.entries[--i]!;
      if (!wanted || wanted.has(e.action)) entries.push({ ...e });
    }
    const more = wanted ? this.entries.slice(0, i).some((e) => wanted.has(e.action)) : i > 0;
    return { entries, cursor: more ? String(i) : null };
  }
}
