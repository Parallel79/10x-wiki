/**
 * Cloudflare Worker host: the composition root for one install.
 *
 * Not a layer in spec 2.1. It wires adapters into core and serves the
 * surfaces, so it is the one place allowed to touch both Cloudflare
 * (the `agents` HTTP wrapper, bindings) and our packages.
 * Keep it thin: no bundle rules here.
 */
import { createMcpHandler } from "agents/mcp/server";
import { createMcpServer } from "@10x-wiki/surface-mcp";

const VERSION = "0.0.0";

const mcp = createMcpHandler(() => createMcpServer({ version: VERSION }), { route: "/mcp" });

export default {
  async fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp") return mcp(request, env, ctx);
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler;
