/**
 * MCP surface (spec 2.1, 8). Thin: every tool calls core and formats the
 * result. May import only @10x-wiki/core and the protocol libraries allowed
 * in layers.json. Never a vendor SDK, so it is not tied to Cloudflare.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ping } from "@10x-wiki/core";

export interface McpSurfaceOptions {
  version: string;
}

/** Builds a fresh MCP server. The host calls this once per request. */
export function createMcpServer({ version }: McpSurfaceOptions): McpServer {
  const server = new McpServer({ name: "10x-wiki", version });

  server.registerTool(
    "ping",
    {
      title: "Ping",
      description: "Check that the 10x Wiki server is reachable.",
      outputSchema: z.object({
        ok: z.literal(true),
        service: z.literal("10x-wiki"),
        version: z.string(),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const result = ping(version);
      return {
        content: [{ type: "text", text: `pong (10x-wiki ${result.version})` }],
        structuredContent: { ...result },
      };
    },
  );

  return server;
}
