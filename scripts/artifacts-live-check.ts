/**
 * D29 live checks against the real Artifacts service, on a scratch repo:
 *   1. a push with no GET info/refs first;
 *   2. uploads killed midway (content-length and chunked) leave the branch unchanged;
 *   3. two racing pushes from the same head: exactly one lands;
 *   4. a fresh clone passes `git fsck --strict --full`, with exactly the expected history.
 *
 * Usage (the token is never printed; keep the directory out of the repo):
 *   D=$(mktemp -d); N=check-d29-$(date +%s)
 *   npx wrangler artifacts repos create $N --namespace 10x-wiki --default-branch main --json > $D/create.json
 *   npx wrangler artifacts repos issue-token $N --namespace 10x-wiki --scope write --ttl 3600 --json > $D/token.json
 *   npx esbuild scripts/artifacts-live-check.ts --bundle --platform=node --format=esm --outfile=$D/check.mjs && node $D/check.mjs $D
 *   npx wrangler artifacts repos delete $N --namespace 10x-wiki --force; rm -rf $D
 */
import { readFileSync, rmSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import https from "node:https";
import { blob, commit, pack, push, tree, ZERO_OID, type GitObject } from "../packages/adapters/artifacts/src/git";

const dir = process.argv[2]!;
const remote: string = JSON.parse(readFileSync(`${dir}/create.json`, "utf8")).remote;
const token: string = JSON.parse(readFileSync(`${dir}/token.json`, "utf8")).plaintext;
const gitEnv = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader", GIT_CONFIG_VALUE_0: `Authorization: Bearer ${token}`, GIT_TERMINAL_PROMPT: "0" };
const git = (args: string[], cwd?: string) => execFileSync("git", args, { env: gitEnv, cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const remoteHead = () => (git(["ls-remote", remote, "refs/heads/main"]).split(/\s+/)[0] || null);
let requests = 0;
const countingFetch: typeof fetch = (input, init) => { requests++; return fetch(input, init); };
const sig = (t: number) => ({ name: "10x Wiki check", email: "check@10x-wiki.invalid", time: t });
let clock = 1796400000;

async function change(parent: string | null, files: Record<string, string>, message: string) {
  const blobs: GitObject[] = []; const entries = [];
  for (const [name, content] of Object.entries(files)) { const b = await blob(content); blobs.push(b); entries.push({ name, mode: "100644", oid: b.oid }); }
  const t = await tree(entries);
  const c = await commit({ tree: t.oid, parents: parent ? [parent] : [], author: sig(++clock), committer: sig(clock), message });
  return { oid: c.oid, pack: (await pack([...blobs, t, c])).bytes };
}
const send = (old: string, c: { oid: string; pack: Uint8Array }) => push({ remote, token, ref: "refs/heads/main", oldOid: old, newOid: c.oid, pack: c.pack, fetch: countingFetch });

/** A client that dies mid-upload: headers say the full length, half the body is sent, then the socket is destroyed. */
function killedUpload(old: string, c: { oid: string; pack: Uint8Array }, fraction: number, chunked: boolean): Promise<string> {
  const pkt = (s: string) => (s.length + 4).toString(16).padStart(4, "0") + s;
  const body = Buffer.concat([Buffer.from(pkt(`${old} ${c.oid} refs/heads/main\0report-status agent=10x-wiki\n`) + "0000"), Buffer.from(c.pack)]);
  return new Promise((resolve) => {
    const req = https.request(`${remote}/git-receive-pack`, { method: "POST", headers: { "content-type": "application/x-git-receive-pack-request", authorization: `Bearer ${token}`, ...(chunked ? { "transfer-encoding": "chunked" } : { "content-length": body.length }) } });
    req.on("response", (res) => resolve(`server replied ${res.statusCode} before the cut`));
    req.on("error", () => resolve("connection closed by us"));
    req.write(body.subarray(0, Math.floor(body.length * fraction)), () => setTimeout(() => { req.destroy(); resolve("connection destroyed mid-upload"); }, 300));
  });
}
const big = (n: number, seed: number) => { let s = ""; let x = seed; while (s.length < n) { x = (x * 1103515245 + 12345) % 2 ** 31; s += x.toString(36); } return s; };
const results: Record<string, unknown> = {};
const check = (name: string, pass: boolean, detail: unknown) => { results[name] = { pass, detail }; console.log(`${pass ? "PASS" : "FAIL"}  ${name}  ${JSON.stringify(detail)}`); };

// 1. Push with no GET info/refs first.
const c1 = await change(null, { "a.md": "one\n" }, "c1");
const r1 = await send(ZERO_OID, c1);
check("1. push without info/refs (POST only)", r1.kind === "ok" && remoteHead() === c1.oid && requests === 1, { outcome: r1, httpRequests: requests });

// 2. Uploads killed midway: content-length and chunked, early and late cuts, on a ~3 MB pack.
for (const [fraction, chunked] of [[0.1, false], [0.5, false], [0.95, false], [0.5, true], [0.95, true]] as const) {
  const c2 = await change(c1.oid, { "a.md": "two\n", "big.md": big(3_000_000, fraction * 100 + (chunked ? 1 : 0)) }, "killed");
  const how = await killedUpload(c1.oid, c2, fraction, chunked);
  await new Promise((r) => setTimeout(r, 3000));
  const head = remoteHead();
  check(`2. killed upload at ${fraction * 100}% (${chunked ? "chunked" : "content-length"}, ${Math.round(c2.pack.length / 1024)} KB)`, head === c1.oid, { how, headUnchanged: head === c1.oid });
}
// The repo still takes a normal push afterwards.
const c2 = await change(c1.oid, { "a.md": "two\n" }, "c2");
const r2 = await send(c1.oid, c2);
check("2. normal push after the killed ones", r2.kind === "ok" && remoteHead() === c2.oid, r2);

// 3. Racing pushes from the same head, 5 rounds.
let head = c2.oid; const losers: string[] = []; let round = 0;
for (round = 1; round <= 5; round++) {
  const a = await change(head, { "a.md": `race ${round} a\n` }, `race ${round} a`);
  const b = await change(head, { "a.md": `race ${round} b\n`, "b.md": "b\n" }, `race ${round} b`);
  const [ra, rb] = await Promise.all([send(head, a), send(head, b)]);
  const now = remoteHead();
  const oneWon = [ra.kind, rb.kind].filter((k) => k === "ok").length === 1;
  const winner = ra.kind === "ok" ? a.oid : b.oid;
  check(`3. race round ${round}`, oneWon && now === winner, { a: ra, b: rb, headIsWinner: now === winner });
  losers.push(ra.kind === "ok" ? b.oid : a.oid);
  head = now!;
}

// 4. Fresh clone passes fsck.
const clone = mkdtempSync(`${dir}/clone-`);
git(["clone", "--quiet", remote, clone]);
let fsck = "";
try { fsck = execFileSync("git", ["fsck", "--strict", "--full", "--no-dangling"], { cwd: clone, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) + "clean"; } catch (e) { fsck = String((e as { stderr?: string }).stderr ?? e); }
const log = git(["log", "--format=%s", "main"], clone).split("\n");
const missingLosers = losers.every((l) => { try { git(["cat-file", "-e", `${l}^{commit}`], clone); return false; } catch { return true; } });
check("4. fresh clone: git fsck --strict --full", fsck.endsWith("clean") && fsck.trim() === "clean", fsck.trim());
check("4. history is exactly c1, c2 and the 5 race winners", log.length === 7 && log.at(-1) === "c1" && !log.includes("killed") && missingLosers, { log: log.reverse() });
rmSync(clone, { recursive: true, force: true });
console.log(JSON.stringify({ allPass: Object.values(results).every((r) => (r as { pass: boolean }).pass) }));
