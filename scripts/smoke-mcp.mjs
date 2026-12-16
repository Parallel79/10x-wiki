#!/usr/bin/env node
// Checks a running Worker over Streamable HTTP.
//   node scripts/smoke-mcp.mjs https://<worker>/mcp
// Without a token: /mcp must refuse with a challenge, and OAuth discovery must answer.
// With MCP_TOKEN set (an access token from a real sign-in): calls ping and whoami,
// then get_guide("help"), whose links must be on this install (D164).
const url = process.argv[2] ?? "http://localhost:8787/mcp";
const token = process.env.MCP_TOKEN;
const origin = new URL(url).origin;

async function rpc(id, method, params) {
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
  const text = await res.text();
  return { res, text };
}

function parse(text) {
  const body = text.trimStart().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:")).slice(5);
  return JSON.parse(body);
}

function check(ok, message) {
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
  if (!ok) process.exitCode = 1;
}

if (!token) {
  const { res } = await rpc(1, "tools/list", {});
  const challenge = res.headers.get("www-authenticate") ?? "";
  check(res.status === 401, `/mcp without a token -> ${res.status}`);
  check(challenge.includes("resource_metadata="), `challenge: ${challenge}`);
  const pr = await fetch(`${origin}/.well-known/oauth-protected-resource/mcp`).then((r) => r.json());
  check(pr.resource === url && pr.authorization_servers?.[0] === origin, `protected resource: ${JSON.stringify(pr)}`);
  const as = await fetch(`${origin}/.well-known/oauth-authorization-server`).then((r) => r.json());
  check(as.issuer === origin, `issuer ${as.issuer}`);
  check(as.client_id_metadata_document_supported === true, "CIMD supported");
  check(Boolean(as.registration_endpoint), `dynamic registration at ${as.registration_endpoint}`);
  check(Boolean(as.revocation_endpoint), `revocation at ${as.revocation_endpoint}`);
} else {
  for (const name of ["ping", "whoami"]) {
    const { res, text } = await rpc(2, "tools/call", { name, arguments: {} });
    check(res.status === 200, `${name}: HTTP ${res.status}`);
    if (res.status === 200) console.log(`     ${parse(text).result.content[0].text}`);
  }
  const { res, text } = await rpc(3, "tools/call", { name: "get_guide", arguments: { topic: "help" } });
  check(res.status === 200, `get_guide("help"): HTTP ${res.status}`);
  if (res.status === 200) {
    const help = parse(text).result.content[0].text;
    const links = [...help.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);
    const elsewhere = links.filter((l) => !l.startsWith(`${origin}/docs/`));
    check(links.length > 0 && elsewhere.length === 0, `get_guide("help"): ${links.length} links, all under ${origin}/docs/${elsewhere.length ? `; not: ${elsewhere.slice(0, 3).join(", ")}` : ""}`);
    if (process.env.SHOW_HELP) console.log(help);
  }
}
