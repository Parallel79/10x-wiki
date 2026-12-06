/**
 * Zip files for "Download everything" and "Restore a bundle from a zip" (S7).
 *
 * Writing streams: one file at a time is packed and handed to the browser,
 * so neither a bundle nor the zip is ever held in memory whole. Each file is
 * deflated on its own (web-standard CompressionStream), and its size and
 * checksum go in its header, so the zip opens in every common tool.
 *
 * Reading is for a file someone uploads, so it trusts nothing. Before
 * unpacking anything it refuses, in plain words: anything that isn't a
 * plain zip (zip64, encryption, split archives, unknown compression);
 * names that could leave the folder they're unpacked into (absolute paths,
 * "..", backslashes, drive letters, control characters) or repeat; links;
 * entries whose headers disagree or that overlap (a known zip bomb trick);
 * and sizes that deflate couldn't produce. While unpacking, a file that
 * grows past the size it declared is stopped at once, and its checksum and
 * text are checked. Core then checks paths, sizes and page rules again.
 */

const enc = new TextEncoder();

/** A refusal with a message that is safe to show the person. */
export class ZipRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipRefused";
  }
}

// ── CRC-32 ────────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function through(bytes: Uint8Array, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ── Writing ───────────────────────────────────────────────────────────────

export interface ZipEntry {
  readonly path: string;
  readonly content: string;
}

const MAX_U32 = 0xffffffff;
const MAX_ENTRIES = 0xffff;

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.min(Math.max(d.getUTCFullYear(), 1980), 2107);
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

/** One file's local record and its central directory record. */
async function packEntry(entry: ZipEntry, offset: number, when: Date): Promise<{ local: Uint8Array; central: Uint8Array }> {
  const name = enc.encode(entry.path);
  const data = enc.encode(entry.content);
  const crc = crc32(data);
  const deflated = data.length ? await through(data, new CompressionStream("deflate-raw")) : data;
  const stored = deflated.length >= data.length;
  const body = stored ? data : deflated;
  const method = stored ? 0 : 8;
  const { time, date } = dosDateTime(when);
  if (body.length > MAX_U32 || data.length > MAX_U32 || offset > MAX_U32) throw new Error("zip too large");

  const local = new Uint8Array(30 + name.length + body.length);
  const l = new DataView(local.buffer);
  l.setUint32(0, 0x04034b50, true);
  l.setUint16(4, 20, true); // version needed
  l.setUint16(6, 0x0800, true); // names are UTF-8
  l.setUint16(8, method, true);
  l.setUint16(10, time, true);
  l.setUint16(12, date, true);
  l.setUint32(14, crc, true);
  l.setUint32(18, body.length, true);
  l.setUint32(22, data.length, true);
  l.setUint16(26, name.length, true);
  l.setUint16(28, 0, true);
  local.set(name, 30);
  local.set(body, 30 + name.length);

  const central = new Uint8Array(46 + name.length);
  const c = new DataView(central.buffer);
  c.setUint32(0, 0x02014b50, true);
  c.setUint16(4, (3 << 8) | 20, true); // made by: Unix, 2.0
  c.setUint16(6, 20, true);
  c.setUint16(8, 0x0800, true);
  c.setUint16(10, method, true);
  c.setUint16(12, time, true);
  c.setUint16(14, date, true);
  c.setUint32(16, crc, true);
  c.setUint32(20, body.length, true);
  c.setUint32(24, data.length, true);
  c.setUint16(28, name.length, true);
  c.setUint32(38, (0o100644 << 16) >>> 0, true); // a plain file, rw-r--r--
  c.setUint32(42, offset, true);
  central.set(name, 46);
  return { local, central };
}

function endRecord(count: number, size: number, offset: number): Uint8Array {
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, count, true);
  v.setUint16(10, count, true);
  v.setUint32(12, size, true);
  v.setUint32(16, offset, true);
  return end;
}

/**
 * A zip as a stream, packed one entry at a time as the reader asks for more.
 * If the entries fail part-way, the stream errors (the browser shows the
 * download failed). If the reader cancels, the entries are told to stop.
 */
export function zipStream(entries: AsyncIterable<ZipEntry>, when: Date, onError?: (error: unknown) => void): ReadableStream<Uint8Array> {
  const it = entries[Symbol.asyncIterator]();
  const central: Uint8Array[] = [];
  let offset = 0;
  let centralSize = 0;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const next = await it.next();
          if (next.done) {
            for (const record of central) controller.enqueue(record);
            controller.enqueue(endRecord(central.length, centralSize, offset));
            controller.close();
            return;
          }
          if (central.length >= MAX_ENTRIES) throw new Error("too many files for a zip");
          const packed = await packEntry(next.value, offset, when);
          controller.enqueue(packed.local);
          offset += packed.local.length;
          central.push(packed.central);
          centralSize += packed.central.length;
        } catch (error) {
          onError?.(error);
          await it.return?.().catch(() => undefined);
          throw error;
        }
      },
      async cancel() {
        await it.return?.();
      },
    },
    { highWaterMark: 0 },
  );
}

// ── Reading ───────────────────────────────────────────────────────────────

export interface ZipFile {
  readonly path: string;
  /** What it says it unpacks to. */
  readonly size: number;
}

export interface OpenedZip {
  /** Files only; folders are left out. */
  readonly files: readonly ZipFile[];
  /** Unpacks one file as UTF-8 text, or throws ZipRefused. */
  text(path: string): Promise<string>;
}

export interface ZipLimits {
  /** Most entries, folders included. */
  readonly entries: number;
}

interface Entry {
  readonly path: string;
  readonly method: number;
  readonly crc: number;
  readonly compressed: number;
  readonly size: number;
  readonly dataStart: number;
  readonly folder: boolean;
}

const NOT_A_ZIP = "This file isn't a zip, or it's damaged. Choose the zip that Download everything gave you.";
/** Deflate can't shrink anything by much more than about 1030 to 1. */
const MAX_RATIO = 1100;

/** Why a name in a zip is unsafe to unpack, or null. */
export function unsafeName(name: string): string | null {
  if (!name || name.length > 1024) return "a file with no name, or a very long one";
  if (/[\u0000-\u001f\u007f]/.test(name)) return "a name with control characters";
  if (name.includes("\\")) return "a name with a backslash";
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) return "a file placed outside the folder it unpacks into";
  const parts = name.replace(/\/$/, "").split("/");
  if (parts.some((p) => p === ".." || p === "." || p === "")) return "a file placed outside the folder it unpacks into";
  return null;
}

export function openZip(bytes: Uint8Array, limits: ZipLimits): OpenedZip {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const refuse = (why: string): never => {
    throw new ZipRefused(why);
  };

  // The end record: the last 22 bytes, or up to 64 KB earlier if there's a comment.
  if (bytes.length < 22) refuse(NOT_A_ZIP);
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (u32(at) === 0x06054b50 && at + 22 + u16(at + 20) === bytes.length) {
      end = at;
      break;
    }
  }
  if (end < 0) refuse(NOT_A_ZIP);
  const count = u16(end + 10);
  const centralSize = u32(end + 12);
  const centralStart = u32(end + 16);
  if (u16(end + 4) !== 0 || u16(end + 6) !== 0 || u16(end + 8) !== count) refuse("This zip is split into parts. Choose a zip that is one file.");
  if (count === 0xffff || centralStart === MAX_U32 || centralSize === MAX_U32) refuse("This zip is in a format for very large archives (zip64) that a restore doesn't take.");
  if (count > limits.entries) refuse(`This zip has ${count} files; a restore takes at most ${limits.entries}.`);
  if (centralStart + centralSize > end) refuse(NOT_A_ZIP);

  const entries = new Map<string, Entry>();
  const ranges: [number, number][] = [];
  let at = centralStart;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || u32(at) !== 0x02014b50) refuse(NOT_A_ZIP);
    const madeBy = u16(at + 4) >> 8;
    const flags = u16(at + 8);
    const method = u16(at + 10);
    const crc = u32(at + 16);
    const compressed = u32(at + 20);
    const size = u32(at + 24);
    const nameLength = u16(at + 28);
    const extraLength = u16(at + 30);
    const commentLength = u16(at + 32);
    const disk = u16(at + 34);
    const external = u32(at + 38);
    const offset = u32(at + 42);
    const nameBytes = bytes.subarray(at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (at > centralStart + centralSize) refuse(NOT_A_ZIP);

    if (flags & 0x0001 || flags & 0x0040) refuse("This zip is password-protected. Choose the zip as Download everything gave it.");
    if (method !== 0 && method !== 8) refuse("This zip uses a kind of compression a restore doesn't take. Choose the zip as Download everything gave it.");
    if (disk !== 0) refuse("This zip is split into parts. Choose a zip that is one file.");
    if (compressed === MAX_U32 || size === MAX_U32 || offset === MAX_U32) refuse("This zip is in a format for very large archives (zip64) that a restore doesn't take.");
    let name: string;
    try {
      name = flags & 0x0800 ? new TextDecoder("utf-8", { fatal: true }).decode(nameBytes) : asciiOnly(nameBytes);
    } catch {
      refuse("This zip has file names in an encoding a restore doesn't take.");
    }
    const unsafe = unsafeName(name!);
    if (unsafe) refuse(`This zip has ${unsafe}, so it can't be restored.`);
    if (madeBy === 3) {
      const type = (external >>> 16) & 0o170000;
      if (type === 0o120000) refuse("This zip has links in it, so it can't be restored.");
      if (type !== 0 && type !== 0o100000 && type !== 0o040000) refuse("This zip has something in it that isn't a file or a folder, so it can't be restored.");
    }
    const folder = name!.endsWith("/");
    if (folder && size !== 0) refuse(NOT_A_ZIP);
    if (method === 0 && compressed !== size) refuse(NOT_A_ZIP);
    if (method === 8 && size > compressed * MAX_RATIO + 1024) refuse("This zip says a file unpacks to far more than compression allows. It looks like a zip bomb, so it can't be restored.");
    const key = name!.replace(/\/$/, "");
    if (entries.has(key)) refuse("This zip has the same file twice, so it can't be restored.");

    // The local record must agree with the central one.
    if (offset + 30 > centralStart || u32(offset) !== 0x04034b50) refuse(NOT_A_ZIP);
    const localNameLength = u16(offset + 26);
    const localExtraLength = u16(offset + 28);
    const localName = bytes.subarray(offset + 30, offset + 30 + localNameLength);
    if (u16(offset + 8) !== method || !sameBytes(localName, nameBytes)) refuse("This zip's file records don't agree with each other, so it can't be restored.");
    const dataStart = offset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressed;
    if (dataEnd > centralStart) refuse(NOT_A_ZIP);
    ranges.push([offset, dataEnd]);
    entries.set(key, { path: name!, method, crc, compressed, size, dataStart, folder });
  }
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i]![0] < ranges[i - 1]![1]) refuse("This zip's files overlap each other. It looks like a zip bomb, so it can't be restored.");
  }

  const files = [...entries.values()].filter((e) => !e.folder).map((e) => ({ path: e.path, size: e.size }));
  return {
    files,
    async text(path: string): Promise<string> {
      const e = entries.get(path);
      if (!e || e.folder) throw new ZipRefused(`${path} isn't in this zip.`);
      const data = bytes.subarray(e.dataStart, e.dataStart + e.compressed);
      const out = e.method === 0 ? data : await inflate(data, e.size);
      if (out.length !== e.size || crc32(out) !== e.crc) throw new ZipRefused("it is damaged (its checksum doesn't match).");
      try {
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(out);
      } catch {
        throw new ZipRefused("it isn't text. Pages and sources are text files.");
      }
    },
  };
}

/** Unpacks deflated data, stopping the moment it grows past `size`. */
async function inflate(data: Uint8Array, size: number): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  void writer.write(data as Uint8Array<ArrayBuffer>).catch(() => undefined);
  void writer.close().catch(() => undefined);
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = []; // not one buffer of the declared size: that could be a lie
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.length > size) {
        await reader.cancel().catch(() => undefined);
        throw new ZipRefused("it unpacks to more than it says. It looks like a zip bomb.");
      }
      chunks.push(value);
      total += value.length;
    }
  } catch (error) {
    if (error instanceof ZipRefused) throw error;
    throw new ZipRefused("it is damaged and can't be unpacked.");
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

function asciiOnly(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) {
    if (b > 0x7e) throw new Error("not ascii");
    s += String.fromCharCode(b);
  }
  return s;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
