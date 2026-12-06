import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script, no types
import { checkLayers, importsOf } from "../check-layers.mjs";

const repoRoot = join(import.meta.dirname, "..", "..");
const script = join(repoRoot, "scripts", "check-layers.mjs");

/** A throwaway repo with the real layers.json and one file per package. */
function fixture(files: Record<string, string>, coreDeps: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "layers-"));
  cpSync(join(repoRoot, "layers.json"), join(root, "layers.json"));
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ workspaces: ["packages/interfaces", "packages/core", "packages/adapters/*", "packages/surfaces/*", "apps/*"] }),
  );
  const pkgs: Record<string, object> = {
    "packages/interfaces": {},
    "packages/core": { dependencies: coreDeps },
    "packages/adapters/artifacts": {},
    "packages/surfaces/mcp": {},
  };
  for (const [dir, extra] of Object.entries(pkgs)) {
    mkdirSync(join(root, dir, "src"), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), JSON.stringify({ name: dir, ...extra }));
    writeFileSync(join(root, dir, "src", "index.ts"), "export {};\n");
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const core = (code: string) => fixture({ "packages/core/src/index.ts": code });

describe("check-layers: core may not import a vendor SDK", () => {
  it.each([
    ['import { createMcpHandler } from "agents/mcp/server";', "agents/mcp/server"],
    ['import { DurableObject } from "cloudflare:workers";', "cloudflare:workers"],
    ['import type { Foo } from "@cloudflare/workers-types";', "@cloudflare/workers-types"],
    ['import git from "isomorphic-git";', "isomorphic-git"],
    ['import { google } from "googleapis";', "googleapis"],
    ['export { Octokit } from "@octokit/rest";', "@octokit/rest"],
    ['import "some-sdk/register";', "some-sdk/register"],
    ['const m = await import("@google-cloud/storage");', "@google-cloud/storage"],
    ['const m = require("aws-sdk");', "aws-sdk"],
    ['import x = require("@azure/storage-blob");', "@azure/storage-blob"],
    ['import {\n  a,\n  b,\n} from "agents";', "agents"],
    ['import { randomUUID } from "node:crypto";', "node:crypto"],
    ['import { createMcpServer } from "@10x-wiki/surface-mcp";', "@10x-wiki/surface-mcp"],
  ])("rejects %s", (code, spec) => {
    const v = checkLayers(core(code));
    expect(v).toHaveLength(1);
    expect(v[0]).toContain(`core may not import "${spec}"`);
  });

  it("rejects a relative import that reaches into an adapter", () => {
    const v = checkLayers(core('import { backend } from "../../adapters/artifacts/src/index";'));
    expect(v[0]).toContain("leaves the package");
  });

  it("rejects a dynamic import it cannot read", () => {
    const v = checkLayers(core("const name = 'agents'; await import(name);"));
    expect(v[0]).toContain("non-literal dynamic import");
  });

  it("rejects a vendor SDK in core's package.json even if unused", () => {
    const v = checkLayers(fixture({}, { "@cloudflare/workers-oauth-provider": "1.4.0" }));
    expect(v[0]).toContain('may not depend on "@cloudflare/workers-oauth-provider"');
  });

  it("allows interfaces, own files, comments and strings that mention SDKs", () => {
    const v = checkLayers(
      fixture({
        "packages/core/src/index.ts": [
          'import type { X } from "@10x-wiki/interfaces";',
          'import { y } from "./y";',
          '// import "agents";',
          '/* import { DurableObject } from "cloudflare:workers"; */',
          'export const note = "never import(\\"agents\\") here";',
        ].join("\n"),
        "packages/core/src/y.ts": "export const y = 1;",
      }),
    );
    expect(v).toEqual([]);
  });

  it("allows vitest only in test files", () => {
    expect(checkLayers(fixture({ "packages/core/src/a.test.ts": 'import { it } from "vitest";' }))).toEqual([]);
    expect(checkLayers(core('import { it } from "vitest";'))[0]).toContain('may not import "vitest"');
  });
});

describe("check-layers: other layers (spec 2.1)", () => {
  it("lets adapters use vendor SDKs but not core", () => {
    const ok = fixture({ "packages/adapters/artifacts/src/index.ts": 'import { DurableObject } from "cloudflare:workers";\nimport git from "isomorphic-git";' });
    expect(checkLayers(ok)).toEqual([]);
    const bad = fixture({ "packages/adapters/artifacts/src/index.ts": 'import { ping } from "@10x-wiki/core";' });
    expect(checkLayers(bad)[0]).toContain('adapters may not import "@10x-wiki/core"');
  });

  it("allows surfaces exactly core plus the two D4 protocol libraries", () => {
    const config = JSON.parse(readFileSync(join(repoRoot, "layers.json"), "utf8"));
    expect([...config.layers.surfaces.allow].sort()).toEqual(["@10x-wiki/core", "@modelcontextprotocol/server", "zod"]);

    const ok = fixture({
      "packages/surfaces/mcp/src/index.ts": [
        'import { ping } from "@10x-wiki/core";',
        'import { McpServer } from "@modelcontextprotocol/server";',
        'import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";',
        'import { z } from "zod";',
        'import * as z4 from "zod/v4";',
      ].join("\n"),
    });
    expect(checkLayers(ok)).toEqual([]);
  });

  it.each([
    "agents",
    "agents/mcp/server",
    "@modelcontextprotocol/sdk",
    "@modelcontextprotocol/client",
    "@modelcontextprotocol/core",
    "zod-to-json-schema",
    "@10x-wiki/interfaces",
    "@10x-wiki/adapter-artifacts",
    "cloudflare:workers",
    "node:crypto",
    "hono",
  ])("rejects %s in surfaces", (spec) => {
    const v = checkLayers(fixture({ "packages/surfaces/mcp/src/index.ts": `import x from "${spec}";` }));
    expect(v).toEqual([expect.stringContaining(`surfaces may not import "${spec}"`)]);
  });

  it("rejects any other surface dependency in package.json", () => {
    const root = fixture({});
    writeFileSync(
      join(root, "packages/surfaces/mcp/package.json"),
      JSON.stringify({ dependencies: { "@10x-wiki/core": "0", "@modelcontextprotocol/server": "0", zod: "0", agents: "0" } }),
    );
    expect(checkLayers(root)).toEqual([expect.stringContaining('surfaces may not depend on "agents"')]);
  });

  it("lets only the web surface and its editor import markdown-it (D38), and only the editor ProseMirror (S6)", () => {
    const config = JSON.parse(readFileSync(join(repoRoot, "layers.json"), "utf8"));
    expect(config.layers.surfaces.packageAllow).toEqual({
      "packages/surfaces/web": ["markdown-it"],
      "packages/surfaces/web-editor": [
        "markdown-it",
        "prosemirror-commands",
        "prosemirror-history",
        "prosemirror-keymap",
        "prosemirror-markdown",
        "prosemirror-model",
        "prosemirror-schema-list",
        "prosemirror-state",
        "prosemirror-transform",
        "prosemirror-view",
      ],
    });
    const editor = fixture({ "packages/surfaces/web-editor/package.json": JSON.stringify({ dependencies: { "prosemirror-view": "1.43.1" } }), "packages/surfaces/web-editor/src/index.ts": 'import { EditorView } from "prosemirror-view";' });
    expect(checkLayers(editor)).toEqual([]);
    expect(checkLayers(fixture({ "packages/surfaces/web/package.json": "{}", "packages/surfaces/web/src/index.ts": 'import { EditorView } from "prosemirror-view";' }))).toEqual([expect.stringContaining('surfaces may not import "prosemirror-view"')]);
    expect(checkLayers(core('import { Schema } from "prosemirror-model";'))).toEqual([expect.stringContaining('core may not import "prosemirror-model"')]);
    for (const [name, rule] of Object.entries(config.layers) as [string, { packageAllow?: object }][]) {
      if (name !== "surfaces") expect(rule.packageAllow, `${name} has no package allowances`).toBeUndefined();
    }
    const web = fixture({ "packages/surfaces/web/package.json": JSON.stringify({ dependencies: { "markdown-it": "15.0.3" } }), "packages/surfaces/web/src/index.ts": 'import MarkdownIt from "markdown-it";\nimport { ping } from "@10x-wiki/core";' });
    expect(checkLayers(web)).toEqual([]);
    expect(checkLayers(fixture({ "packages/surfaces/mcp/src/index.ts": 'import MarkdownIt from "markdown-it";' }))).toEqual([expect.stringContaining('surfaces may not import "markdown-it"')]);
    expect(checkLayers(core('import MarkdownIt from "markdown-it";'))).toEqual([expect.stringContaining('core may not import "markdown-it"')]);
    expect(checkLayers(fixture({ "packages/surfaces/web/package.json": "{}", "packages/surfaces/web/src/index.ts": 'import sanitize from "sanitize-html";' }))).toEqual([expect.stringContaining('surfaces may not import "sanitize-html"')]);
  });

  it.each(["@modelcontextprotocol/server", "zod"])("still rejects %s in core", (spec) => {
    expect(checkLayers(core(`import x from "${spec}";`))).toEqual([expect.stringContaining(`core may not import "${spec}"`)]);
  });

  it("keeps surfaces off vendor SDKs and adapters", () => {
    const v = checkLayers(fixture({ "packages/surfaces/mcp/src/index.ts": 'import { createMcpHandler } from "agents/mcp/server";\nimport { backend } from "@10x-wiki/adapter-artifacts";' }));
    expect(v).toHaveLength(2);
  });

  it("keeps interfaces dependency-free", () => {
    expect(checkLayers(fixture({ "packages/interfaces/src/index.ts": 'import { ping } from "@10x-wiki/core";' }))).toHaveLength(1);
  });

  it("fails a package that no layer claims", () => {
    const root = fixture({});
    mkdirSync(join(root, "packages/adapters/drive/src"), { recursive: true });
    writeFileSync(join(root, "packages/adapters/drive/package.json"), "{}");
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    pkg.workspaces.push("packages/stray");
    mkdirSync(join(root, "packages/stray"), { recursive: true });
    writeFileSync(join(root, "packages/stray/package.json"), "{}");
    writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
    expect(checkLayers(root)).toEqual([expect.stringContaining("packages/stray: package is not assigned")]);
  });
});

describe("check-layers CLI", () => {
  it("exits 1 on a violation, so the build fails", () => {
    const root = core('import git from "isomorphic-git";');
    expect(() => execFileSync("node", [script, root], { stdio: "pipe" })).toThrow(/Layer check failed/);
  });

  it("passes on this repository", () => {
    expect(checkLayers(repoRoot)).toEqual([]);
  });
});

describe("importsOf", () => {
  it("finds every import form with line numbers", () => {
    const found = importsOf('import a from "a";\nexport * from "b";\nimport "c";\nconst d = await import("d");\nexport type { E } from "e";');
    expect(found).toEqual(expect.arrayContaining([
      { spec: "a", line: 1 }, { spec: "b", line: 2 }, { spec: "c", line: 3 }, { spec: "d", line: 4 }, { spec: "e", line: 5 },
    ]));
  });
});
