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
    // The cursor is the position to continue below (newest first).
    const end = query.cursor !== undefined ? Number(query.cursor) : this.entries.length;
    const start = Math.max(0, end - limit);
    const entries = this.entries.slice(start, end).reverse().map((e) => ({ ...e }));
    return { entries, cursor: start > 0 ? String(start) : null };
  }
}
