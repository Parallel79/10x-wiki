import { describe, expect, it } from "vitest";
import { licenceNotice, sourceFile, sourceUrl } from "./index";

describe("source offer", () => {
  it("names the upstream tag and the tree hash", () => {
    expect(sourceUrl("0.1.0", "abc123")).toBe("https://github.com/Parallel79/10x-wiki/tree/v0.1.0#abc123");
    expect(sourceUrl("0.1.0", "abc123")).not.toBe(sourceUrl("0.2.0", "abc123"));
    expect(sourceUrl("0.1.0", "abc123")).not.toBe(sourceUrl("0.1.0", "def456"));
  });

  it("lets SOURCE_URL replace the upstream tree", () => {
    expect(sourceUrl("0.1.0", "abc123", "https://fork.example/src/")).toBe("https://fork.example/src");
    expect(sourceUrl("0.1.0", "abc123", "not a url")).toBe(sourceUrl("0.1.0", "abc123"));
  });

  it("points licence files at the tree, ignoring the tree-hash fragment", () => {
    const source = sourceUrl("0.1.0", "abc123");
    expect(sourceFile(source, "LICENSE")).toBe("https://github.com/Parallel79/10x-wiki/tree/v0.1.0/LICENSE");
    expect(sourceFile("https://fork.example/src", "NOTICE")).toBe("https://fork.example/src/NOTICE");
  });

  it("builds one notice from the version, the tree and SOURCE_URL", () => {
    const notice = licenceNotice("0.1.0", "abc123", "https://fork.example/src");
    expect(notice.sourceUrl).toBe("https://fork.example/src");
    expect(notice.licenseUrl).toBe("https://fork.example/src/LICENSE");
    expect(notice.noticeUrl).toBe("https://fork.example/src/NOTICE");
    expect(notice.commercialUrl).toBe("https://fork.example/src/COMMERCIAL-LICENSE.md");
    expect(notice.copyright).toBe("Copyright (c) 2026 1617289 B.C. Ltd.");
    expect(notice.licenseId).toBe("AGPL-3.0-only");
  });
});
