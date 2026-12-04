/**
 * The little git a save needs (D29): object encoding, a packfile, and the
 * smart-HTTP receive-pack exchange. No clone: the adapter reads the current
 * tree through the Artifacts binding and sends only the objects a change
 * creates, so memory and transfer grow with the change, not the bundle.
 *
 * Runtime-neutral (Web Crypto, CompressionStream, fetch), so it is tested in
 * Node against real git as well as in workerd against Artifacts.
 */

export type Oid = string;
export const ZERO_OID: Oid = "0".repeat(40);

export type ObjectType = "commit" | "tree" | "blob";
const TYPE_CODE: Record<ObjectType, number> = { commit: 1, tree: 2, blob: 3 };

export interface GitObject {
  readonly type: ObjectType;
  readonly oid: Oid;
  readonly body: Uint8Array;
}

const utf8 = new TextEncoder();

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function toHex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

function fromHex(hex: string): Uint8Array {
  if (!/^[0-9a-f]{40}$/.test(hex)) throw new TypeError(`not an object id: ${hex}`);
  const out = new Uint8Array(20);
  for (let i = 0; i < 20; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function sha1(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-1", data));
}

export async function gitObject(type: ObjectType, body: Uint8Array): Promise<GitObject> {
  const header = utf8.encode(`${type} ${body.length}\0`);
  return { type, body, oid: toHex(await sha1(concat([header, body]))) };
}

export const blob = (content: string) => gitObject("blob", utf8.encode(content));

export interface TreeEntry {
  readonly name: string;
  /** "100644" file, "100755" executable, "120000" symlink, "40000" tree. */
  readonly mode: string;
  readonly oid: Oid;
}

/** Git sorts tree entries by name bytes, comparing a tree as if its name ended in "/". */
function treeOrder(a: TreeEntry, b: TreeEntry): number {
  const ka = utf8.encode(a.mode === "40000" ? `${a.name}/` : a.name);
  const kb = utf8.encode(b.mode === "40000" ? `${b.name}/` : b.name);
  const n = Math.min(ka.length, kb.length);
  for (let i = 0; i < n; i++) if (ka[i] !== kb[i]) return ka[i]! - kb[i]!;
  return ka.length - kb.length;
}

/** A valid tree entry name: what git itself accepts. */
export function validName(name: string): boolean {
  return name.length > 0 && name !== "." && name !== ".." && name.toLowerCase() !== ".git" && !/[/\0]/.test(name);
}

export function tree(entries: readonly TreeEntry[]): Promise<GitObject> {
  const parts: Uint8Array[] = [];
  for (const e of [...entries].sort(treeOrder)) {
    parts.push(utf8.encode(`${e.mode} ${e.name}\0`), fromHex(e.oid));
  }
  return gitObject("tree", concat(parts));
}

export interface Signature {
  readonly name: string;
  readonly email: string;
  /** Unix seconds, UTC. */
  readonly time: number;
}

/** Git forbids these in a signature; they would corrupt the header. */
const clean = (s: string) => s.replace(/[<>\n\r\0]/g, "").trim() || "unknown";

export function commit(c: { tree: Oid; parents: readonly Oid[]; author: Signature; committer: Signature; message: string }): Promise<GitObject> {
  const sig = (s: Signature) => `${clean(s.name)} <${clean(s.email)}> ${Math.floor(s.time)} +0000`;
  const lines = [`tree ${c.tree}`, ...c.parents.map((p) => `parent ${p}`), `author ${sig(c.author)}`, `committer ${sig(c.committer)}`];
  return gitObject("commit", utf8.encode(`${lines.join("\n")}\n\n${c.message}`));
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function u32(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}

function objectHeader(type: ObjectType, size: number): Uint8Array {
  const bytes: number[] = [];
  let byte = (TYPE_CODE[type] << 4) | (size & 15);
  size = Math.floor(size / 16);
  while (size > 0) {
    bytes.push(byte | 0x80);
    byte = size & 127;
    size = Math.floor(size / 128);
  }
  bytes.push(byte);
  return new Uint8Array(bytes);
}

/** A version 2 packfile holding exactly these objects, undeltified, in this order. */
export async function pack(objects: readonly GitObject[]): Promise<{ bytes: Uint8Array; offsets: number[] }> {
  const parts: Uint8Array[] = [utf8.encode("PACK"), u32(2), u32(objects.length)];
  const offsets: number[] = [];
  let at = 12;
  for (const o of objects) {
    const entry = concat([objectHeader(o.type, o.body.length), await deflate(o.body)]);
    parts.push(entry);
    at += entry.length;
    offsets.push(at); // where the pack stands once this object is complete
  }
  const body = concat(parts);
  return { bytes: concat([body, await sha1(body)]), offsets };
}

function pktLine(text: string): Uint8Array {
  const data = utf8.encode(text);
  return concat([utf8.encode((data.length + 4).toString(16).padStart(4, "0")), data]);
}

function readPktLines(bytes: Uint8Array): string[] {
  const lines: string[] = [];
  const text = new TextDecoder();
  let at = 0;
  while (at + 4 <= bytes.length) {
    const len = parseInt(text.decode(bytes.subarray(at, at + 4)), 16);
    if (Number.isNaN(len)) break;
    if (len === 0) {
      at += 4;
      continue; // flush
    }
    lines.push(text.decode(bytes.subarray(at + 4, at + len)).replace(/\n$/, ""));
    at += len;
  }
  return lines;
}

export interface PushRequest {
  /** The repo's HTTPS remote, ending in .git. */
  readonly remote: string;
  /** A write token, sent as a bearer token. */
  readonly token: string;
  readonly ref: string;
  /** ZERO_OID when the ref must not exist yet. */
  readonly oldOid: Oid;
  readonly newOid: Oid;
  readonly pack: Uint8Array;
  /**
   * Test hook: send the command and only this many bytes of the pack, then fail the upload,
   * as a process killed mid-push would.
   */
  readonly killAfterBytes?: number;
  readonly fetch?: typeof fetch;
}

export type PushOutcome =
  | { readonly kind: "ok" }
  /** The server refused the ref update: someone else moved the ref (compare-and-swap failed) or the pack was bad. */
  | { readonly kind: "rejected"; readonly reason: string }
  /** We do not know whether it landed (network, server error, killed). The caller must look. */
  | { readonly kind: "unknown"; readonly reason: string };

/**
 * One receive-pack round trip. The command line carries the old id, so the
 * server updates the ref only if it still points there: a compare-and-swap.
 */
export async function push(req: PushRequest): Promise<PushOutcome> {
  const command = concat([pktLine(`${req.oldOid} ${req.newOid} ${req.ref}\0report-status agent=10x-wiki\n`), utf8.encode("0000")]);
  const body = concat([command, req.pack]);
  let payload: BodyInit = body as Uint8Array<ArrayBuffer>;
  if (req.killAfterBytes !== undefined) {
    const cut = Math.min(body.length - 1, command.length + req.killAfterBytes);
    payload = new ReadableStream({
      start(controller) {
        controller.enqueue(body.slice(0, cut));
        controller.error(new Error("push killed part-way (test hook)"));
      },
    });
  }
  let res: Response;
  try {
    res = await (req.fetch ?? fetch)(`${req.remote}/git-receive-pack`, {
      method: "POST",
      headers: {
        "content-type": "application/x-git-receive-pack-request",
        accept: "application/x-git-receive-pack-result",
        authorization: `Bearer ${req.token}`,
        "user-agent": "git/10x-wiki",
      },
      body: payload,
    });
  } catch (error) {
    return { kind: "unknown", reason: error instanceof Error ? error.message : String(error) };
  }
  const bytes = new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (!res.ok) return { kind: res.status >= 500 ? "unknown" : "rejected", reason: `HTTP ${res.status}` };
  const lines = readPktLines(bytes);
  const unpack = lines.find((l) => l.startsWith("unpack "));
  const status = lines.find((l) => l.startsWith(`ok ${req.ref}`) || l.startsWith(`ng ${req.ref}`));
  if (unpack === "unpack ok" && status?.startsWith("ok ")) return { kind: "ok" };
  if (status?.startsWith("ng ") || (unpack && unpack !== "unpack ok")) {
    return { kind: "rejected", reason: [unpack, status].filter(Boolean).join("; ") };
  }
  return { kind: "unknown", reason: `unexpected reply: ${lines.slice(0, 3).join(" | ") || "(empty)"}` };
}
