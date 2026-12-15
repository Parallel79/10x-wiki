/**
 * Cloudflare Artifacts storage (spec 2.2, 5, 6; decisions D29, D30).
 *
 * - A bundle is one repo, `artifacts:<repo name>`. Its details (name,
 *   description, audience, owner) live as JSON in the repo's description.
 * - Reads go through the Worker binding: the branch head, then trees down to
 *   the page, then the blob. A page's revision is its blob id.
 * - A change is one commit with the metadata as trailers, pushed with
 *   receive-pack. The command names the head we built on, so the server moves
 *   the branch only if nobody else did: a compare-and-swap. Only the new
 *   objects are sent; nothing is cloned (D29).
 * - Change records live in a per-bundle Durable Object (ChangeIndex), a cache
 *   of the history that is checked against the repo head before every use
 *   and rebuilt from the repo when it falls behind.
 */
import {
  AdapterError,
  bundleId,
  isAdapterError,
  type AppliedChange,
  type BundleExport,
  type BundleId,
  BUNDLE_KINDS,
  type BundleInfo,
  type BundleKind,
  type ChangeDetail,
  type ChangeId,
  type ChangeMeta,
  type ChangePage,
  type ChangeQuery,
  type ChangeRecord,
  type ChangeSet,
  type CloneAccess,
  type NewBundle,
  type Page,
  type PageEdit,
  type PageRef,
  type RestoredPage,
  type RevertOptions,
  type Storage,
  type StorageCapabilities,
  type StorageContext,
} from "@10x-wiki/interfaces";
import { blob, commit, pack, push, tree, validName, ZERO_OID, type GitObject, type Oid, type TreeEntry } from "./git";
import { formatMessage, parseMessage } from "./message";
import type { ChangeIndex, IndexEntry, IndexedPage, IndexedRecord } from "./change-index";

const BACKEND = "artifacts";
const BRANCH = "main";
const REF = `refs/heads/${BRANCH}`;
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{1,62}$/;
const COMMITTER = { name: "10x Wiki", email: "wiki@10x-wiki.invalid" };
const ATTEMPTS = 3;

/** What one adapter instance asked of Artifacts. Used for the A2 measurement. */
export interface ArtifactsUsage {
  /** Binding reads: log, readTree, readBlob, readCommit, info (billed at 100:1). */
  reads: number;
  /** Repo creates and git pushes (1 operation each). */
  operations: number;
  /** Tokens created (billed at 5:1). */
  tokens: number;
  /** Request bytes sent in pushes. */
  pushBytes: number;
}

export interface ArtifactsStorageOptions {
  readonly artifacts: Artifacts;
  readonly changes: DurableObjectNamespace<ChangeIndex>;
  /** Lifetime of the write token minted for each push, seconds. Min 60. */
  readonly tokenTtl?: number;
  /** For tests: what the git push uses to reach the server. */
  readonly fetch?: typeof fetch;
  /** For tests: commits read per page of the log when the index catches up. Default 100. */
  readonly logPage?: number;
}

interface Head {
  readonly commit: Oid | null;
  readonly tree: Oid | null;
}

interface BundleRecord {
  readonly v: 1;
  readonly name: string;
  readonly description: string;
  readonly audience: string;
  readonly owner: string;
  readonly personal: boolean;
  readonly createdAt: string;
  /** Absent for a memory bank; "skills" for the skills bank (D131). Older code ignores it. */
  readonly kind?: BundleKind;
}

export class ArtifactsStorage implements Storage {
  readonly backend = BACKEND;
  readonly capabilities: StorageCapabilities = { externalEdits: false, createsBundles: true, clones: true };
  readonly usage: ArtifactsUsage = { reads: 0, operations: 0, tokens: 0, pushBytes: 0 };

  private failAfter: number | null = null;

  constructor(private readonly options: ArtifactsStorageOptions) {}

  async listBundles(_ctx: StorageContext): Promise<BundleInfo[]> {
    const out: BundleInfo[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.options.artifacts.list({ limit: 200, ...(cursor ? { cursor } : {}) });
      this.usage.reads++;
      for (const repo of page.repos) {
        const info = bundleInfo(repo.name, repo.description);
        if (info) out.push(info);
      }
      cursor = page.cursor;
      release(page);
    } while (cursor);
    return out.sort((a, b) => compare(a.createdAt, b.createdAt) || compare(a.id, b.id));
  }

  async createBundle(ctx: StorageContext, bundle: NewBundle): Promise<BundleInfo> {
    if (!bundle.name.trim()) throw new AdapterError("invalid", "A bundle needs a name.");
    const record: BundleRecord = {
      v: 1,
      name: bundle.name,
      description: bundle.description,
      audience: bundle.audience,
      owner: bundle.owner ?? ctx.principal.id,
      personal: bundle.personal ?? false,
      createdAt: new Date().toISOString(),
      ...(bundle.kind ? { kind: bundle.kind } : {}),
    };
    const name = `b-${randomHex(8)}`;
    release(await this.options.artifacts.create(name, { description: JSON.stringify(record), setDefaultBranch: BRANCH }).catch(unavailable));
    this.usage.operations++;
    return bundleInfo(name, JSON.stringify(record))!;
  }

  read(_ctx: StorageContext, bundle: BundleId, path: string): Promise<Page | null> {
    return this.withRepo(bundle, async (repo) => {
      const head = await this.head(repo);
      const oid = await this.reader(repo).file(head.tree, path);
      return oid ? { path, content: await this.text(repo, oid), revision: oid } : null;
    });
  }

  list(_ctx: StorageContext, bundle: BundleId, prefix = ""): Promise<PageRef[]> {
    return this.withRepo(bundle, (repo) => this.files(repo, prefix));
  }

  async applyChange(_ctx: StorageContext, bundle: BundleId, change: ChangeSet): Promise<AppliedChange> {
    checkEdits(change.edits);
    return this.withRepo(bundle, (repo) =>
      this.write(bundle, repo, change.meta, null, async (head, reader) => {
        await refuseStale(reader, head, change.edits);
        return change.edits.map((e) => ({ path: e.path, content: "delete" in e ? null : e.content }));
      }),
    );
  }

  listChanges(_ctx: StorageContext, bundle: BundleId, query: ChangeQuery = {}): Promise<ChangePage> {
    return this.withRepo(bundle, (repo) => this.changes(bundle, repo, query));
  }

  getChange(_ctx: StorageContext, bundle: BundleId, id: ChangeId): Promise<ChangeDetail | null> {
    return this.withRepo(bundle, async (repo) => {
      const found = await (await this.synced(bundle, repo)).get(id);
      try {
        return found ? { ...withBundle(bundle, found), pages: found.pages.map((p) => ({ ...p })) } : null;
      } finally {
        release(found);
      }
    });
  }

  revertChange(_ctx: StorageContext, bundle: BundleId, id: ChangeId, meta: ChangeMeta, options: RevertOptions = {}): Promise<AppliedChange> {
    return this.withRepo(bundle, async (repo) => {
      const index = await this.synced(bundle, repo);
      const target = await index.get(id);
      const found = target ? { revertedBy: target.revertedBy, pages: target.pages.map((p) => ({ ...p })) } : null;
      release(target);
      if (!found) throw new AdapterError("not_found", "No such change in this bundle.");
      if (found.revertedBy) throw new AdapterError("already_undone", "This change was already undone.");
      const skip = new Set(options.skip ?? []);
      const pages = found.pages.filter((p) => !skip.has(p.path));

      return this.write(bundle, repo, meta, id, async (head, reader) => {
        // Refused if a page moved since the change, or a later change touched it
        // (revisions are blob ids, so content that came back would hide that).
        const touched = await index.touchedAfter(id, pages.map((p) => p.path));
        const moved = new Set([...touched]);
        release(touched);
        for (const p of pages) if ((await reader.file(head.tree, p.path)) !== p.after) moved.add(p.path);
        if (moved.size) throw new AdapterError("conflict", "Later edits changed the same pages.", [...moved].sort(compare));

        const restored: RestoredPage[] = [];
        for (const p of pages) restored.push({ path: p.path, content: p.before ? await this.text(repo, p.before) : null });
        const extra = options.alsoApply ? [...(await options.alsoApply(restored.map((r) => ({ ...r }))))] : [];
        if (extra.some((e) => restored.some((r) => r.path === e.path))) throw new AdapterError("invalid", "An added edit touches a page the undo restores.");
        if (extra.length) {
          checkEdits(extra);
          await refuseStale(reader, head, extra);
        }
        if (restored.length + extra.length === 0) throw new AdapterError("invalid", "Nothing to undo.");
        return [...restored, ...extra.map((e) => ({ path: e.path, content: "delete" in e ? null : e.content }))];
      });
    });
  }

  /**
   * One snapshot: the head tree is read once, and files() reads each blob by
   * its id, so a save landing meanwhile doesn't show. Blobs are read one at a
   * time and handed on, never all held at once.
   */
  export(_ctx: StorageContext, bundle: BundleId): Promise<BundleExport> {
    return this.withRepo(bundle, async (repo) => {
      const info = await repo.info();
      this.usage.reads++;
      const description = info?.description ?? null;
      release(info);
      const head = await this.head(repo);
      const refs = (await this.reader(repo).files(head.tree, "")).sort((a, b) => compare(a.path, b.path));
      const self = this;
      return {
        bundle: bundleInfo(localName(bundle), description)!,
        at: head.commit,
        count: refs.length,
        async *files() {
          if (!refs.length) return;
          const r = await self.repo(bundle);
          try {
            for (const ref of refs) yield { path: ref.path, content: await self.text(r, ref.oid), revision: ref.oid };
          } finally {
            release(r);
          }
        },
      };
    });
  }

  /** A read-only token for git (S7). Minted per request and not kept; it ends by itself. */
  cloneAccess(_ctx: StorageContext, bundle: BundleId, seconds: number): Promise<CloneAccess> {
    return this.withRepo(bundle, async (repo) => {
      const info = await repo.info();
      this.usage.reads++;
      const remote = info.remote;
      release(info);
      const token = await repo.createToken("read", Math.min(Math.max(60, Math.floor(seconds)), 86_400)).catch(unavailable);
      this.usage.tokens++;
      try {
        return { remote, token: token.plaintext, expiresAt: new Date(token.expiresAt).toISOString() };
      } finally {
        release(token);
      }
    });
  }

  /**
   * The doctor's test save (S8): one commit to a repo called "doctor", which
   * has no bundle record so it is never listed as a bundle, then read back.
   */
  async selfTest(_ctx: StorageContext): Promise<void> {
    const name = "doctor";
    let repo: ArtifactsRepo;
    try {
      repo = await this.options.artifacts.get(name);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "NOT_FOUND") unavailable(error);
      release(await this.options.artifacts.create(name, { setDefaultBranch: BRANCH }).catch(unavailable));
      repo = await this.options.artifacts.get(name).catch(unavailable);
    }
    try {
      const head = await this.head(repo).catch(unavailable);
      const stamp = `checked ${new Date().toISOString()} ${randomHex(4)}\n`;
      const b = await blob(stamp);
      const t = await tree([{ name: "check.txt", mode: "100644", oid: b.oid }]);
      const seconds = Math.floor(Date.now() / 1000);
      const c = await commit({ tree: t.oid, parents: head.commit ? [head.commit] : [], author: { ...COMMITTER, time: seconds }, committer: { ...COMMITTER, time: seconds }, message: "doctor: test save\n" });
      const packed = await pack([b, t, c]);
      const info = await repo.info().catch(unavailable);
      const remote = info.remote;
      release(info);
      const token = await repo.createToken("write", 60).catch(unavailable);
      const plaintext = token.plaintext;
      release(token);
      const outcome = await push({ remote, token: plaintext, ref: REF, oldOid: head.commit ?? ZERO_OID, newOid: c.oid, pack: packed.bytes, ...(this.options.fetch ? { fetch: this.options.fetch } : {}) });
      if (outcome.kind !== "ok") throw new AdapterError("unavailable", "Storage didn't accept a test save.");
      const after = await this.head(repo).catch(unavailable);
      if (after.commit !== c.oid) throw new AdapterError("unavailable", "Storage took the test save but doesn't show it.");
      const oid = await this.reader(repo).file(after.tree, "check.txt");
      if (!oid || (await this.text(repo, oid)) !== stamp) throw new AdapterError("unavailable", "Storage gave back something other than the test save.");
    } finally {
      release(repo);
    }
  }

  // Test hook (StorageHarness): the next push dies after sending this many
  // page blobs. Not part of the Storage interface.
  failNextWriteAfter(pages: number): void {
    this.failAfter = pages;
  }

  /**
   * Rebuilds the bundle's change index from the repo. Normally automatic;
   * exposed for the doctor check and tests.
   */
  rebuildIndex(bundle: BundleId): Promise<void> {
    return this.withRepo(bundle, async (repo) => {
      await this.index(bundle).reset();
      await this.synced(bundle, repo);
    });
  }

  private async files(repo: ArtifactsRepo, prefix: string): Promise<PageRef[]> {
    const head = await this.head(repo);
    const refs = await this.reader(repo).files(head.tree, prefix);
    return refs.map((f) => ({ path: f.path, revision: f.oid })).sort((a, b) => compare(a.path, b.path));
  }

  private async changes(bundle: BundleId, repo: ArtifactsRepo, query: ChangeQuery): Promise<ChangePage> {
    const index = await this.synced(bundle, repo);
    const page = await index.list({ ...query });
    try {
      return { changes: page.changes.map((r) => withBundle(bundle, r)), cursor: page.cursor };
    } finally {
      release(page); // Durable Object RPC results hold resources too
    }
  }

  /** The repo handle is an RPC stub: released when the operation ends. */
  private async withRepo<T>(bundle: BundleId, fn: (repo: ArtifactsRepo) => Promise<T>): Promise<T> {
    const repo = await this.repo(bundle);
    try {
      return await fn(repo);
    } finally {
      release(repo);
    }
  }

  /**
   * Builds and pushes one commit. `prepare` checks the edits against the head
   * and returns the pages to write (content null to delete). If someone else
   * moved the branch in between, the push is refused and we start again from
   * the new head, where `prepare` refuses with stale if our bases moved.
   */
  private async write(
    bundle: BundleId,
    repo: ArtifactsRepo,
    meta: ChangeMeta,
    revertOf: ChangeId | null,
    prepare: (head: Head, reader: TreeReader) => Promise<{ path: string; content: string | null }[]>,
  ): Promise<AppliedChange> {
    const index = this.index(bundle);
    let failAfter = this.failAfter;
    this.failAfter = null;

    for (let attempt = 1; ; attempt++) {
      const head = await this.head(repo);
      const reader = this.reader(repo);
      const writes = (await prepare(head, reader)).sort((a, b) => compare(a.path, b.path));

      // Objects: page blobs first (the failure hook counts them), then trees, then the commit.
      const blobs = new Map<string, GitObject>();
      for (const w of writes) if (w.content !== null) blobs.set(w.path, await blob(w.content));
      const trees: GitObject[] = [];
      const root = await buildTree(reader, head.tree, "", new Map(writes.map((w) => [w.path, blobs.get(w.path)?.oid ?? null])), trees);
      const rootOid = root ?? EMPTY_TREE;
      if (root === null) trees.push(await tree([]));
      const time = Date.parse(meta.time);
      const seconds = Number.isNaN(time) ? Math.floor(Date.now() / 1000) : Math.floor(time / 1000);
      const c = await commit({
        tree: rootOid,
        parents: head.commit ? [head.commit] : [],
        author: { name: meta.actor, email: meta.actor.includes("@") ? meta.actor : `${meta.actor}@10x-wiki.invalid`, time: seconds },
        committer: { ...COMMITTER, time: seconds },
        message: formatMessage(meta, revertOf),
      });
      const objects = [...blobs.values(), ...trees, c];
      const packed = await pack(objects);

      const info = await repo.info();
      let token: Awaited<ReturnType<ArtifactsRepo["createToken"]>>;
      try {
        token = await repo.createToken("write", Math.max(60, this.options.tokenTtl ?? 120));
      } finally {
        release(info);
      }
      release(token);
      this.usage.reads++;
      this.usage.tokens++;
      // The hook: cut the upload once this many page blobs are fully sent.
      const killAfterBytes = failAfter === null ? undefined : failAfter === 0 || blobs.size === 0 ? 0 : packed.offsets[Math.min(failAfter, blobs.size) - 1]!;
      failAfter = null;
      const outcome = await push({
        remote: info.remote,
        token: token.plaintext,
        ref: REF,
        oldOid: head.commit ?? ZERO_OID,
        newOid: c.oid,
        pack: packed.bytes,
        ...(killAfterBytes !== undefined ? { killAfterBytes } : {}),
        ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
      });
      this.usage.operations++;
      this.usage.pushBytes += packed.bytes.length;

      let landed = outcome.kind === "ok";
      if (!landed) {
        // Rejected or unknown: look at what the server has now.
        const now = await this.head(repo);
        if (now.commit === c.oid) landed = true;
        else if (now.commit === head.commit) {
          throw new AdapterError("unavailable", `Storage failed part-way; nothing was applied. (${outcome.kind === "ok" ? "" : outcome.reason})`);
        } else if (attempt >= ATTEMPTS) {
          throw new AdapterError("stale", "The bundle kept changing while saving. Try again.", writes.map((w) => w.path));
        } else continue; // someone else's change landed first; check our bases again
      }

      const pages: IndexedPage[] = [];
      for (const w of writes) {
        pages.push({ path: w.path, before: await reader.file(head.tree, w.path), after: blobs.get(w.path)?.oid ?? null });
      }
      // Best effort: if this fails, the next read catches up from the repo.
      try {
        if ((await index.head()) === head.commit) await index.append(head.commit, [{ id: c.oid, meta, revertOf, pages }]);
      } catch {
        /* repaired on next use */
      }
      return { changeId: c.oid, revisions: Object.fromEntries(pages.map((p) => [p.path, p.after])) };
    }
  }

  /** The change index for this bundle, caught up with the repo's head. */
  private async synced(bundle: BundleId, repo: ArtifactsRepo): Promise<DurableObjectStub<ChangeIndex>> {
    const index = this.index(bundle);
    const indexed = await index.head();
    const head = await this.head(repo);
    if (head.commit === indexed) return index;

    // Walk back from the head to the last commit we indexed, or all the way
    // when the index is empty. (Starting with found = true for an empty index
    // stopped after the first page: only the newest 100 changes, review ST10.)
    const fresh: ArtifactsCommitMetadata[] = [];
    let found = false;
    const size = this.options.logPage ?? 100;
    if (head.commit) {
      for (let offset = 0; ; offset += size) {
        const page = await repo.log({ ref: head.commit, limit: size, offset });
        this.usage.reads++;
        let full = false;
        // Released on every way out, including finding the indexed commit
        // part-way through the page (it used to leak there).
        try {
          for (const c of page) {
            if (c.hash === indexed) {
              found = true;
              break;
            }
            fresh.push(c);
          }
          full = page.length === size;
        } finally {
          release(page);
        }
        if (found || !full) break;
      }
    }
    let from = indexed;
    if (indexed !== null && !found) {
      await index.reset(); // history we do not recognise: rebuild it all
      from = null;
    }
    const treeOf = new Map(fresh.map((c) => [c.hash, c.treeHash]));
    const reader = this.reader(repo);
    const entries: IndexEntry[] = [];
    for (const c of fresh.reverse()) {
      const parent = c.parents[0];
      let parentTree: Oid | null = null;
      if (parent) {
        parentTree = treeOf.get(parent) ?? null;
        if (parentTree === null) {
          const parentCommit = await repo.readCommit(parent);
          this.usage.reads++;
          parentTree = parentCommit?.treeHash ?? null;
          release(parentCommit);
        }
      }
      const parsed = parseMessage(c.message);
      entries.push({
        id: c.hash,
        meta: parsed?.meta ?? {
          actor: c.author.email,
          onBehalfOf: null,
          trigger: "web",
          time: new Date(c.committedAt * 1000).toISOString(),
          sourceId: null,
          summary: c.message.split("\n", 1)[0] ?? "",
        },
        revertOf: parsed?.revertOf ?? null,
        pages: await reader.diff(parentTree, c.treeHash),
      });
    }
    await index.append(from, entries); // false: someone else caught it up first
    return index;
  }

  private index(bundle: BundleId): DurableObjectStub<ChangeIndex> {
    const ns = this.options.changes;
    return ns.get(ns.idFromName(bundle));
  }

  private async repo(bundle: BundleId): Promise<ArtifactsRepo> {
    const name = localName(bundle);
    for (let wait = 50; ; wait *= 2) {
      try {
        const repo = await this.options.artifacts.get(name);
        this.usage.reads++;
        return repo;
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "NOT_FOUND" || code === "INVALID_REPO_NAME") throw new AdapterError("not_found", "No such bundle.");
        if (code === "CREATE_IN_PROGRESS" && wait < 2000) {
          await new Promise((r) => setTimeout(r, wait));
          continue;
        }
        unavailable(error);
      }
    }
  }

  private async head(repo: ArtifactsRepo): Promise<Head> {
    const page = await repo.log({ ref: BRANCH, limit: 1 });
    this.usage.reads++;
    const [c] = page;
    const head = c ? { commit: c.hash, tree: c.treeHash } : { commit: null, tree: null };
    release(page);
    return head;
  }

  private async text(repo: ArtifactsRepo, oid: Oid): Promise<string> {
    const b = await repo.readBlob(oid);
    this.usage.reads++;
    if (!b) throw new AdapterError("unavailable", "A page's content is missing from storage.");
    // Not Blob.text(): that drops a leading byte-order mark, and pages are kept byte for byte.
    try {
      return new TextDecoder("utf-8", { ignoreBOM: true, fatal: false }).decode(await b.arrayBuffer());
    } finally {
      release(b);
    }
  }

  private reader(repo: ArtifactsRepo): TreeReader {
    return new TreeReader(repo, this.usage);
  }
}

/** Reads trees through the binding, each at most once per operation. */
class TreeReader {
  private cache = new Map<Oid, Promise<ArtifactsTreeEntry[]>>();
  constructor(
    private readonly repo: ArtifactsRepo,
    private readonly usage: ArtifactsUsage,
  ) {}

  entries(oid: Oid | null): Promise<ArtifactsTreeEntry[]> {
    if (oid === null || oid === EMPTY_TREE) return Promise.resolve([]);
    let found = this.cache.get(oid);
    if (!found) {
      this.usage.reads++;
      found = this.repo.readTree(oid).then((e) => {
        const entries = e ? [...e] : [];
        release(e);
        return entries;
      });
      this.cache.set(oid, found);
    }
    return found;
  }

  /** The blob id of a file, or null if there is no file at that path. */
  async file(root: Oid | null, path: string): Promise<Oid | null> {
    const parts = path.split("/");
    let at = root;
    for (let i = 0; i < parts.length; i++) {
      const entry = (await this.entries(at)).find((e) => e.name === parts[i]);
      if (!entry) return null;
      if (i === parts.length - 1) return entry.type === "tree" ? null : entry.hash;
      if (entry.type !== "tree") return null;
      at = entry.hash;
    }
    return null;
  }

  /** Every file under a prefix. Descends only into folders that can match. */
  async files(root: Oid | null, prefix: string, dir = ""): Promise<{ path: string; oid: Oid }[]> {
    const out: { path: string; oid: Oid }[] = [];
    for (const e of await this.entries(root)) {
      const path = dir + e.name;
      if (e.type === "tree") {
        const folder = `${path}/`;
        if (folder.startsWith(prefix) || prefix.startsWith(folder)) out.push(...(await this.files(e.hash, prefix, folder)));
      } else if (path.startsWith(prefix)) out.push({ path, oid: e.hash });
    }
    return out;
  }

  /** Files that differ between two trees, with their blob ids before and after. */
  async diff(a: Oid | null, b: Oid | null, dir = ""): Promise<IndexedPage[]> {
    if (a === b) return [];
    const left = new Map((await this.entries(a)).map((e) => [e.name, e]));
    const right = new Map((await this.entries(b)).map((e) => [e.name, e]));
    const out: IndexedPage[] = [];
    for (const name of new Set([...left.keys(), ...right.keys()])) {
      const l = left.get(name);
      const r = right.get(name);
      if (l?.hash === r?.hash && l?.type === r?.type) continue;
      const path = dir + name;
      const lTree = l?.type === "tree" ? l.hash : null;
      const rTree = r?.type === "tree" ? r.hash : null;
      if (lTree || rTree) out.push(...(await this.diff(lTree, rTree, `${path}/`)));
      const lFile = l && l.type !== "tree" ? l.hash : null;
      const rFile = r && r.type !== "tree" ? r.hash : null;
      if (lFile !== rFile) out.push({ path, before: lFile, after: rFile });
    }
    return out.sort((x, y) => compare(x.path, y.path));
  }
}

/**
 * The new tree for `dir` with these files set (blob id) or removed (null).
 * Pushes every new tree into `out`, children first. Null when the folder ends
 * up empty: git keeps no empty folders.
 */
async function buildTree(reader: TreeReader, oid: Oid | null, dir: string, edits: Map<string, Oid | null>, out: GitObject[]): Promise<Oid | null> {
  const entries = new Map<string, TreeEntry>((await reader.entries(oid)).map((e) => [e.name, { name: e.name, mode: e.mode, oid: e.hash }]));
  const here = new Map<string, Oid | null>();
  const below = new Map<string, Map<string, Oid | null>>();
  for (const [path, blobOid] of edits) {
    const rest = path.slice(dir.length);
    const slash = rest.indexOf("/");
    if (slash < 0) here.set(rest, blobOid);
    else {
      const name = rest.slice(0, slash);
      const sub = below.get(name) ?? new Map<string, Oid | null>();
      sub.set(path, blobOid);
      below.set(name, sub);
    }
  }
  for (const [name, blobOid] of here) {
    const existing = entries.get(name);
    if (existing?.mode === "40000" || below.has(name)) throw new AdapterError("invalid", `"${dir}${name}" is both a page and a folder.`, [`${dir}${name}`]);
    if (blobOid === null) entries.delete(name);
    else entries.set(name, { name, mode: existing?.mode ?? "100644", oid: blobOid });
  }
  for (const [name, sub] of below) {
    const existing = entries.get(name);
    if (existing && existing.mode !== "40000") throw new AdapterError("invalid", `"${dir}${name}" is both a page and a folder.`, [`${dir}${name}`]);
    const child = await buildTree(reader, existing?.oid ?? null, `${dir}${name}/`, sub, out);
    if (child === null) entries.delete(name);
    else entries.set(name, { name, mode: "40000", oid: child });
  }
  if (entries.size === 0) return null;
  const t = await tree([...entries.values()]);
  out.push(t);
  return t.oid;
}

function checkEdits(edits: readonly PageEdit[]): void {
  const paths = edits.map((e) => e.path);
  if (paths.length === 0) throw new AdapterError("invalid", "A change needs at least one edit.");
  if (new Set(paths).size !== paths.length) throw new AdapterError("invalid", "A change may touch each page once.");
  for (const p of paths) {
    if (!p.split("/").every(validName)) throw new AdapterError("invalid", `"${p}" is not a path this storage can hold.`, [p]);
  }
}

async function refuseStale(reader: TreeReader, head: Head, edits: readonly PageEdit[]): Promise<void> {
  const stale: string[] = [];
  for (const e of edits) {
    const current = await reader.file(head.tree, e.path);
    const ok = "delete" in e ? current !== null && current === e.baseRevision : e.baseRevision === null ? current === null : current === e.baseRevision;
    if (!ok) stale.push(e.path);
  }
  if (stale.length) throw new AdapterError("stale", "Some pages changed since they were read.", stale.sort(compare));
}

function withBundle(bundle: BundleId, r: IndexedRecord): ChangeRecord {
  return { id: r.id, bundle, meta: r.meta, paths: r.paths, revertOf: r.revertOf, revertedBy: r.revertedBy };
}

function bundleInfo(name: string, description: string | null): BundleInfo | null {
  try {
    const r = JSON.parse(description ?? "") as Partial<BundleRecord>;
    if (r.v !== 1 || typeof r.name !== "string") return null;
    return {
      id: bundleId(BACKEND, name),
      name: r.name,
      description: r.description ?? "",
      audience: r.audience ?? "",
      owner: r.owner ?? "",
      personal: r.personal === true,
      createdAt: r.createdAt ?? "",
      ...(typeof r.kind === "string" && (BUNDLE_KINDS as readonly string[]).includes(r.kind) ? { kind: r.kind } : {}),
    };
  } catch {
    return null;
  }
}

function localName(bundle: BundleId): string {
  const prefix = `${BACKEND}:`;
  const name = bundle.startsWith(prefix) ? bundle.slice(prefix.length) : "";
  if (!REPO_NAME.test(name)) throw new AdapterError("not_found", "No such bundle.");
  return name;
}

function unavailable(error: unknown): never {
  if (isAdapterError(error)) throw error;
  const code = (error as { code?: string }).code ?? "error";
  throw new AdapterError("unavailable", `Artifacts failed (${code}); nothing was applied.`);
}

/** RPC stubs and results (the Artifacts binding's and our Durable Objects') hold resources until disposed. Symbol.dispose is not in our TypeScript lib yet; workerd has it. */
function release(value: unknown): void {
  const dispose = (Symbol as unknown as { dispose?: symbol }).dispose;
  if (dispose && value && typeof value === "object") (value as Record<symbol, (() => void) | undefined>)[dispose]?.();
}

function randomHex(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
