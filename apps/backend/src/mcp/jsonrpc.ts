import {
  PAYMENT_META_KEY,
  PAYMENT_REQUIRED_CODE,
  TOOL_BY_NAME,
  type ToolCallContext,
} from "./tools.ts";

/**
 * A minimal Model Context Protocol server over JSON-RPC 2.0. It implements the handful of methods a
 * tools-only remote server needs (`initialize`, `tools/list`, `tools/call`, `ping`) and answers each
 * request with a single JSON response, which is the Streamable HTTP shape MCP clients accept for a
 * non-streaming call. The transport is Hono (see routes.ts); this file is pure and testable.
 */

export const SERVER_INFO = { name: "sinon", version: "0.1.0" } as const;
export const DEFAULT_PROTOCOL_VERSION = "2025-06-18";

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: JsonRpcId;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export function jsonRpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message, ...(data !== undefined ? { data } : {}) } };
}

function ok(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function toolList() {
  return {
    tools: Array.from(TOOL_BY_NAME.values()).map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.inputSchema,
    })),
  };
}

/**
 * Handles one JSON-RPC message. Returns a response object, or null for a notification (a message
 * with no id, such as `notifications/initialized`), which the transport answers with no body.
 */
export async function handleMcpMessage(
  message: JsonRpcRequest,
  call: ToolCallContext["call"],
): Promise<JsonRpcResponse | null> {
  const id = message.id ?? null;
  const method = message.method;
  const isNotification = message.id === undefined || message.id === null;

  if (!method) {
    return isNotification ? null : jsonRpcError(id, -32600, "invalid request: no method");
  }

  switch (method) {
    case "initialize": {
      const requested =
        (message.params?.protocolVersion as string | undefined) ?? DEFAULT_PROTOCOL_VERSION;
      return ok(id, {
        protocolVersion: requested,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
      });
    }
    case "ping":
      return ok(id, {});
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;
    case "tools/list":
      return ok(id, toolList());
    case "tools/call": {
      const params = message.params ?? {};
      const name = params.name as string | undefined;
      const tool = name ? TOOL_BY_NAME.get(name) : undefined;
      if (!tool) return jsonRpcError(id, -32602, `unknown tool: ${name ?? "(none)"}`);

      const rawArgs = (params.arguments as Record<string, unknown> | undefined) ?? {};
      const parsed = tool.input.safeParse(rawArgs);
      if (!parsed.success) {
        return jsonRpcError(id, -32602, "invalid tool arguments", { issues: parsed.error.issues });
      }

      const meta = params._meta as Record<string, unknown> | undefined;
      const ctx: ToolCallContext = { call, payment: meta?.[PAYMENT_META_KEY] };

      const outcome = await tool.handler(parsed.data as Record<string, unknown>, ctx);
      if (outcome.kind === "payment") {
        return jsonRpcError(id, PAYMENT_REQUIRED_CODE, outcome.message, outcome.data);
      }
      return ok(id, outcome.result);
    }
    default:
      return isNotification ? null : jsonRpcError(id, -32601, `method not found: ${method}`);
  }
}
