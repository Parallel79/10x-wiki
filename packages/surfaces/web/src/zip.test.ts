/**
 * The zip writer and the defensive reader (S7). The writer's output reads
 * back exactly; every hostile archive is refused, in plain words, before
 * anything is unpacked (or, for a file that lies about its size, the moment
 * it grows past it).
 */
import { describe, expect, it } from "vitest";
import { crc32, openZip, unsafeName, zipStream, ZipRefused, type ZipEntry } from "./zip";

const enc = new TextEncoder();
const WHEN = new Date("2026-12-05T10:30:00Z");

async function* from(entries: ZipEntry[]) {
  for (const e of entries) yield e;
}

async function zip(entries: ZipEntry[]): Promise<Uint8Array> {
  return new Uint8Array(await new Response(zipStream(from(entries), WHEN)).arrayBuffer());
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
}

interface RawEntry {
  name: string;
  data: Uint8Array; // as stored (already compressed if method 8)
  method?: number;
  flags?: number;
  size?: number; // declared uncompressed size
  crc?: number;
  madeBy?: number;
  external?: number;
  localName?: string;
  compressedOverride?: number;
}

/** A zip built by hand, so each field can lie. */
function rawZip(entries: RawEntry[], opts: { endOverride?: (v: DataView) => void } = {}): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const lname = enc.encode(e.localName ?? e.name);
    const method = e.method ?? 0;
    const size = e.size ?? e.data.length;
    const crc = e.crc ?? crc32(e.data);
    const compressed = e.compressedOverride ?? e.data.length;
    const local = new Uint8Array(30 + lname.length + e.data.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, e.flags ?? 0x0800, true);
    l.setUint16(8, method, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, compressed, true);
    l.setUint32(22, size, true);
    l.setUint16(26, lname.length, true);
    local.set(lname, 30);
    local.set(e.data, 30 + lname.length);
    const central = new Uint8Array(46 + name.length);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, ((e.madeBy ?? 3) << 8) | 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, e.flags ?? 0x0800, true);
    c.setUint16(10, method, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, compressed, true);
    c.setUint32(24, size, true);
    c.setUint16(28, name.length, true);
    c.setUint32(38, e.external ?? (0o100644 << 16) >>> 0, true);
    c.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const cdSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, entries.length, true);
  v.setUint16(10, entries.length, true);
  v.setUint32(12, cdSize, true);
  v.setUint32(16, offset, true);
  opts.endOverride?.(v);
  const out = new Uint8Array(offset + cdSize + 22);
  let at = 0;
  for (const p of [...locals, ...centrals, end]) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const LIMITS = { entries: 1000 };
const refusal = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ZipRefused);
    return (error as Error).message;
  }
  throw new Error("expected a refusal");
};
const refusalAsync = async (p: Promise<unknown>): Promise<string> => {
  const error = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ZipRefused);
  return (error as Error).message;
};

describe("writing", () => {
  it("reads back exactly what went in, in order, deflated where that helps", async () => {
    const entries = [
      { path: "README.txt", content: "hello\n" },
      { path: "bundles/a/memory/x.md", content: "---\ntitle: X\n---\n\n" + "words ".repeat(2000) },
      { path: "bundles/a/memory/empty.md", content: "" },
      { path: "bundles/a/raw/é ü 日本.md", content: "Unicode ✓ \u2028 line\r\n\uFEFFbom" },
    ];
    const bytes = await zip(entries);
    const opened = openZip(bytes, LIMITS);
    expect(opened.files.map((f) => f.path)).toEqual(entries.map((e) => e.path));
    for (const e of entries) expect(await opened.text(e.path)).toBe(e.content);
    // Repetitive text is deflated: the zip is far smaller than its content.
    expect(bytes.length).toBeLessThan(4000);
  });

  it("an empty download is still a valid zip", async () => {
    expect(openZip(await zip([]), LIMITS).files).toEqual([]);
  });

  it("stops reading its entries when the reader cancels, and tells them", async () => {
    let stopped = false;
    async function* many() {
      try {
        for (let i = 0; ; i++) yield { path: `f${i}.md`, content: "x".repeat(1000) };
      } finally {
        stopped = true;
      }
    }
    const reader = zipStream(many(), WHEN).getReader();
    await reader.read();
    await reader.read();
    await reader.cancel();
    expect(stopped).toBe(true);
  });

  it("errors the stream when an entry fails part-way, and reports it", async () => {
    const seen: unknown[] = [];
    async function* failing() {
      yield { path: "a.md", content: "a" };
      throw new Error("storage went away");
    }
    const res = new Response(zipStream(failing(), WHEN, (e) => seen.push(e)));
    await expect(res.arrayBuffer()).rejects.toThrow("storage went away");
    expect(seen).toHaveLength(1);
  });
});

describe("names that could escape", () => {
  it.each([
    ["../evil.md", "outside"],
    ["bundles/a/../../evil.md", "outside"],
    ["/etc/passwd", "outside"],
    ["C:/Windows/evil.md", "outside"],
    ["bundles\\a\\x.md", "backslash"],
    ["bundles/a/./x.md", "outside"],
    ["bundles//x.md", "outside"],
    ["bundles/a/x\u0000.md", "control"],
  ])("refuses %s", (name, why) => {
    expect(unsafeName(name)).toContain(why);
    const message = refusal(() => openZip(rawZip([{ name, data: enc.encode("x") }]), LIMITS));
    expect(message).toMatch(/can't be restored/);
  });

  it("allows ordinary names and folders", () => {
    expect(unsafeName("bundles/my-team/memory/plan.md")).toBeNull();
    expect(unsafeName("bundles/my-team/")).toBeNull();
  });
});

describe("hostile or unusual zips", () => {
  const ok = (name = "a.md") => ({ name, data: enc.encode("hello") });

  it("refuses something that isn't a zip", () => {
    expect(refusal(() => openZip(enc.encode("not a zip at all, just text"), LIMITS))).toMatch(/isn't a zip/);
    expect(refusal(() => openZip(new Uint8Array(0), LIMITS))).toMatch(/isn't a zip/);
  });

  it("refuses a password-protected entry", () => {
    expect(refusal(() => openZip(rawZip([{ ...ok(), flags: 0x0801 }]), LIMITS))).toMatch(/password/);
  });

  it("refuses an unknown compression method", () => {
    expect(refusal(() => openZip(rawZip([{ ...ok(), method: 12 }]), LIMITS))).toMatch(/kind of compression/);
  });

  it("refuses a link", () => {
    expect(refusal(() => openZip(rawZip([{ ...ok(), external: (0o120777 << 16) >>> 0 }]), LIMITS))).toMatch(/links/);
  });

  it("refuses a device or other special file", () => {
    expect(refusal(() => openZip(rawZip([{ ...ok(), external: (0o060644 << 16) >>> 0 }]), LIMITS))).toMatch(/isn't a file or a folder/);
  });

  it("refuses the same name twice", () => {
    expect(refusal(() => openZip(rawZip([ok("a.md"), ok("a.md")]), LIMITS))).toMatch(/same file twice/);
  });

  it("refuses records that disagree", () => {
    expect(refusal(() => openZip(rawZip([{ ...ok("a.md"), localName: "b.md" }]), LIMITS))).toMatch(/don't agree/);
  });

  it("refuses overlapping entries (the overlapped-file zip bomb)", () => {
    // The first entry claims a compressed size that runs over the second entry's record.
    const second = ok("b.md");
    const firstData = enc.encode("aaaa");
    const bytes = rawZip([{ name: "a.md", data: firstData, compressedOverride: firstData.length + 30 + 4 + 5, size: firstData.length + 39 }, second]);
    expect(refusal(() => openZip(bytes, LIMITS))).toMatch(/overlap|zip bomb|isn't a zip/);
  });

  it("refuses a size that deflate couldn't produce (a declared zip bomb)", async () => {
    const data = await deflate(new Uint8Array(1000));
    expect(refusal(() => openZip(rawZip([{ name: "bomb.md", data, method: 8, size: 4_000_000_000, crc: 0 }]), LIMITS))).toMatch(/zip bomb/);
  });

  it("stops a file the moment it unpacks past its stated size", async () => {
    const real = new Uint8Array(5_000_000); // 5 MB of zeros deflates to a few KB
    const data = await deflate(real);
    const opened = openZip(rawZip([{ name: "bomb.md", data, method: 8, size: 1000, crc: 0 }]), LIMITS);
    expect(await refusalAsync(opened.text("bomb.md"))).toMatch(/more than it says|zip bomb/);
  });

  it("refuses a damaged file (checksum)", async () => {
    const opened = openZip(rawZip([{ ...ok(), crc: 12345 }]), LIMITS);
    expect(await refusalAsync(opened.text("a.md"))).toMatch(/checksum/);
  });

  it("refuses a file that isn't text", async () => {
    const opened = openZip(rawZip([{ name: "a.md", data: new Uint8Array([0xff, 0xfe, 0x00, 0xc3]) }]), LIMITS);
    expect(await refusalAsync(opened.text("a.md"))).toMatch(/isn't text/);
  });

  it("refuses zip64 and split archives", () => {
    expect(refusal(() => openZip(rawZip([ok()], { endOverride: (v) => v.setUint32(16, 0xffffffff, true) }), LIMITS))).toMatch(/zip64/);
    expect(refusal(() => openZip(rawZip([ok()], { endOverride: (v) => v.setUint16(4, 1, true) }), LIMITS))).toMatch(/split/);
  });

  it("refuses more entries than the limit, before reading them", () => {
    const many = Array.from({ length: 12 }, (_, i) => ok(`f${i}.md`));
    expect(refusal(() => openZip(rawZip(many), { entries: 10 }))).toMatch(/at most 10/);
  });

  it("refuses names in an old encoding it can't read safely", () => {
    const bytes = rawZip([{ name: "x.md", data: enc.encode("x"), flags: 0 }]);
    // Put a non-ASCII byte in the (non-UTF-8) name, in both records.
    for (let i = 0; i < bytes.length - 4; i++) if (bytes[i] === 0x78 && bytes[i + 1] === 0x2e && bytes[i + 2] === 0x6d) bytes[i] = 0xe9;
    expect(refusal(() => openZip(bytes, LIMITS))).toMatch(/encoding/);
  });

  it("skips folders but reads the files in them", async () => {
    const opened = openZip(rawZip([{ name: "bundles/", data: new Uint8Array(0) }, ok("bundles/a.md")]), LIMITS);
    expect(opened.files).toEqual([{ path: "bundles/a.md", size: 5 }]);
    expect(await opened.text("bundles/a.md")).toBe("hello");
  });
});
