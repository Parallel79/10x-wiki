#!/usr/bin/env node
// Calls the MCP `ping` tool on a running Worker over Streamable HTTP.
// Usage: node scripts/smoke-mcp.mjs https://<worker>.workers.dev/mcp
const url = process.argv[2] ?? "http://localhost:8787/mcp";

async function rpc(id, method, params) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status} ${text}`);
  const body = text.trimStart().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:")).slice(5);
  const msg = JSON.parse(body);
  if (msg.error) throw new Error(`${method}: ${JSON.stringify(msg.error)}`);
  return msg.result;
}

const init = await rpc(1, "initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "10x-wiki-smoke", version: "0" },
});
console.log(`initialize: ${init.serverInfo.name} ${init.serverInfo.version}, protocol ${init.protocolVersion}`);
const { tools } = await rpc(2, "tools/list", {});
console.log(`tools/list: ${tools.map((t) => t.name).join(", ")}`);
const call = await rpc(3, "tools/call", { name: "ping", arguments: {} });
console.log(`tools/call ping: ${call.content[0].text} ${JSON.stringify(call.structuredContent)}`);
if (call.structuredContent?.ok !== true) process.exit(1);
