/**
 * MCP surface (spec 2.1, 8). Thin: every tool calls core and formats the
 * result. Imports only @10x-wiki/core and, per decision D4, the protocol
 * libraries @modelcontextprotocol/server and zod.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Core, Principal } from "@10x-wiki/core";

export interface McpSurfaceOptions {
  version: string;
  core: Core;
  /** Already authenticated by the host through core. */
  principal: Principal;
}

/** Builds a fresh MCP server for one signed-in person. The host calls this once per request. */
export function createMcpServer({ version, core, principal }: McpSurfaceOptions): McpServer {
  const server = new McpServer({ name: "10x-wiki", version });
  const readOnly = { readOnlyHint: true, idempotentHint: true, openWorldHint: false } as const;

  server.registerTool(
    "ping",
    {
      title: "Ping",
      description: "Check that the 10x Wiki server is reachable.",
      outputSchema: z.object({ ok: z.literal(true), service: z.literal("10x-wiki"), version: z.string() }),
      annotations: readOnly,
    },
    async () => {
      const result = core.ping();
      return {
        content: [{ type: "text", text: `pong (10x-wiki ${result.version})` }],
        structuredContent: { ...result },
      };
    },
  );

  server.registerTool(
    "whoami",
    {
      title: "Who am I",
      description: "Show which email this 10x Wiki connection is signed in as.",
      outputSchema: z.object({ email: z.string(), type: z.literal("person") }),
      annotations: readOnly,
    },
    async () => {
      const me = core.whoami(principal);
      return {
        content: [{ type: "text", text: `Signed in to 10x Wiki as ${me.email}.` }],
        structuredContent: { ...me },
      };
    },
  );

  return server;
}
