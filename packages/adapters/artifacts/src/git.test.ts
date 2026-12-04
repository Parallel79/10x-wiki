/**
 * The git encoding and push, checked against real git (Node). A small HTTP
 * server pipes each request into `git receive-pack --stateless-rpc`, the
 * same program a git server runs behind smart HTTP.
 */
import { execFileSync, spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { blob, commit, pack, push, tree, ZERO_OID, type GitObject } from "./git";

let dir: string;
let repo: string;
let server: Server;
let remote: string;
const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "10x-git-"));
  server = createServer((req, res) => {
    const child = spawn("git", ["receive-pack", "--stateless-rpc", repo]);
    req.pipe(child.stdin);
    req.on("error", () => child.kill());
    req.on("aborted", () => child.kill());
    res.setHeader("content-type", "application/x-git-receive-pack-result");
    child.stdout.pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  remote = `http://127.0.0.1:${port}/repo.git`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  repo = mkdtempSync(join(dir, "r-"));
  execFileSync("git", ["init", "--bare", "-q", "-b", "main", repo]);
});

const sig = { name: "ana@example.com", email: "ana@example.com", time: 1_796_000_000 };

async function firstCommit(files: Record<string, string>, parent: string | null = null) {
  const blobs = await Promise.all(Object.values(files).map(blob));
  const root = await tree(Object.keys(files).map((name, i) => ({ name, mode: "100644", oid: blobs[i]!.oid })));
  const c = await commit({ tree: root.oid, parents: parent ? [parent] : [], author: sig, committer: sig, message: "save: test\n\n10x-Trigger: ai\n" });
  return { objects: [...blobs, root, c] as GitObject[], commit: c, blobs };
}

const send = async (objects: GitObject[], oldOid: string, newOid: string, extra: { killAfterBytes?: number } = {}) =>
  push({ remote, token: "t", ref: "refs/heads/main", oldOid, newOid, pack: (await pack(objects)).bytes, ...extra });

describe("git objects", () => {
  it("hash exactly as git does", async () => {
    const b = await blob("Café ☕\r\nline\n");
    expect(b.oid).toBe(execFileSync("git", ["hash-object", "--stdin"], { input: "Café ☕\r\nline\n", encoding: "utf8" }).trim());
  });

  it("sorts tree entries the way git does (a tree sorts as name + '/')", async () => {
    const b = await blob("x");
    const sub = await tree([{ name: "f", mode: "100644", oid: b.oid }]);
    const t = await tree([
      { name: "a.md", mode: "100644", oid: b.oid },
      { name: "a", mode: "40000", oid: sub.oid },
      { name: "a-b", mode: "100644", oid: b.oid },
    ]);
    const c = await commit({ tree: t.oid, parents: [], author: sig, committer: sig, message: "m\n" });
    expect(await send([b, sub, t, c], ZERO_OID, c.oid)).toEqual({ kind: "ok" });
    expect(git("fsck", "--strict")).toBe("");
    expect(git("ls-tree", "--name-only", "main")).toBe("a-b\na.md\na");
  });
});

describe("push", () => {
  it("creates the branch, and the server stores exactly our commit and content", async () => {
    const { objects, commit: c } = await firstCommit({ "a.md": "hello\n", "b.md": "world\n" });
    expect(await send(objects, ZERO_OID, c.oid)).toEqual({ kind: "ok" });
    expect(git("rev-parse", "main")).toBe(c.oid);
    expect(git("show", "main:a.md")).toBe("hello");
    expect(git("log", "-1", "--format=%(trailers:key=10x-Trigger,valueonly)", "main")).toBe("ai");
  });

  it("sends only new objects on later pushes, reusing what the server has", async () => {
    const one = await firstCommit({ "a.md": "a\n", "b.md": "b\n" });
    await send(one.objects, ZERO_OID, one.commit.oid);
    const a2 = await blob("a2\n");
    const root = await tree([
      { name: "a.md", mode: "100644", oid: a2.oid },
      { name: "b.md", mode: "100644", oid: one.blobs[1]!.oid }, // already on the server
    ]);
    const c2 = await commit({ tree: root.oid, parents: [one.commit.oid], author: sig, committer: sig, message: "two\n" });
    expect(await send([a2, root, c2], one.commit.oid, c2.oid)).toEqual({ kind: "ok" });
    expect(git("show", "main:b.md")).toBe("b");
    expect(git("fsck", "--strict")).toBe("");
  });

  it("is a compare-and-swap: refused when the ref has moved since", async () => {
    const one = await firstCommit({ "a.md": "a\n" });
    await send(one.objects, ZERO_OID, one.commit.oid);
    const two = await firstCommit({ "a.md": "two\n" }, one.commit.oid);
    await send(two.objects, one.commit.oid, two.commit.oid);
    const late = await firstCommit({ "a.md": "late\n" }, one.commit.oid); // built on the old head
    const outcome = await send(late.objects, one.commit.oid, late.commit.oid);
    expect(outcome.kind).toBe("rejected");
    expect(git("rev-parse", "main")).toBe(two.commit.oid);
  });

  it("refuses to create a branch that already exists", async () => {
    const one = await firstCommit({ "a.md": "a\n" });
    await send(one.objects, ZERO_OID, one.commit.oid);
    const other = await firstCommit({ "a.md": "other\n" });
    expect((await send(other.objects, ZERO_OID, other.commit.oid)).kind).toBe("rejected");
  });

  it("leaves the ref alone when the upload is killed part-way", async () => {
    const one = await firstCommit({ "a.md": "a\n" });
    await send(one.objects, ZERO_OID, one.commit.oid);
    const two = await firstCommit({ "a.md": "a2\n", "b.md": "b\n", "c.md": "c\n" }, one.commit.oid);
    const outcome = await send(two.objects, one.commit.oid, two.commit.oid, { killAfterBytes: 30 });
    expect(outcome.kind).not.toBe("ok");
    expect(git("rev-parse", "main")).toBe(one.commit.oid);
  });
});
