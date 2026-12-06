import { Hono } from "hono";
import { handleMcpMessage, type JsonRpcRequest, jsonRpcError } from "./jsonrpc.ts";
import type { ToolCallContext } from "./tools.ts";

export interface McpDeps {
  /** In-process request against the backend HTTP app; the tools reuse the real routes through it. */
  call: ToolCallContext["call"];
}

/**
 * Serves the remote MCP endpoint at `POST /mcp` (the single endpoint behind `mcp.sinonai.xyz`). It
 * accepts one JSON-RPC message or a batch, dispatches each to the MCP handler, and answers with the
 * matching JSON response. A batch of only notifications, or a lone notification, gets a 202 with no
 * body. The tools call back into the same backend app, so every rule the HTTP API enforces holds.
 */
export function mcpRoutes(deps: McpDeps) {
  const app = new Hono();

  app.post("/mcp", async (c) => {
    const body = (await c.req.json().catch(() => undefined)) as
      | JsonRpcRequest
      | JsonRpcRequest[]
      | undefined;
    if (body === undefined) return c.json(jsonRpcError(null, -32700, "parse error"), 400);

    if (Array.isArray(body)) {
      if (body.length === 0) return c.json(jsonRpcError(null, -32600, "empty batch"), 400);
      const responses = (await Promise.all(body.map((m) => handleMcpMessage(m, deps.call)))).filter(
        (r): r is NonNullable<typeof r> => r !== null,
      );
      return responses.length > 0 ? c.json(responses) : c.body(null, 202);
    }

    const response = await handleMcpMessage(body, deps.call);
    return response === null ? c.body(null, 202) : c.json(response);
  });

  // MCP over Streamable HTTP may open a GET stream for server-to-client messages; this server is
  // request/response only, so it declines the stream honestly rather than hanging a connection.
  app.get("/mcp", (c) =>
    c.json(jsonRpcError(null, -32000, "this MCP server is request/response only; use POST"), 405),
  );

  return app;
}
