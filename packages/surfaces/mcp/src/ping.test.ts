import { describe, expect, it } from "vitest";
import { createMcpServer } from "./index";

// Exercises the real MCP request path: initialize, tools/list, tools/call.
// Uses the protocol library's own web-standard handler, not the Cloudflare host.
import { createMcpHandler } from "@modelcontextprotocol/server";

async function rpc(handler: (r: Request) => Promise<Response>, id: number, method: string, params: unknown) {
  const res = await handler(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    }),
  );
  const text = await res.text();
  const json = text.startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5);
  return JSON.parse(json);
}

describe("MCP ping tool", () => {
  it("is listed and answers pong", async () => {
    const h = createMcpHandler(() => createMcpServer({ version: "test" }));
    const handler = (r: Request) => h.fetch(r);
    const init = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } };
    await rpc(handler, 1, "initialize", init);

    const list = await rpc(handler, 2, "tools/list", {});
    expect(list.result.tools.map((t: { name: string }) => t.name)).toContain("ping");

    const call = await rpc(handler, 3, "tools/call", { name: "ping", arguments: {} });
    expect(call.result.structuredContent).toEqual({ ok: true, service: "10x-wiki", version: "test" });
  });
});
