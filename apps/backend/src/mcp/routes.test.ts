import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PROTOCOL_VERSION, handleMcpMessage } from "./jsonrpc.ts";
import { mcpRoutes } from "./routes.ts";
import type { ToolCallContext } from "./tools.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fake backend that answers a quote, so a tools/call can be exercised end to end. */
const quoteBackend: ToolCallContext["call"] = async (req) => {
  const url = new URL(req.url);
  if (req.method === "POST" && url.pathname === "/v1/quote")
    return json(200, { target: {}, quotes: [] });
  return json(404, { error: "not found" });
};

test("initialize echoes the protocol version and advertises tools", async () => {
  const res = await handleMcpMessage(
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } },
    quoteBackend,
  );
  assert.equal(res?.error, undefined);
  const result = res?.result as {
    protocolVersion: string;
    capabilities: { tools: unknown };
    serverInfo: { name: string };
  };
  assert.equal(result.protocolVersion, "2025-03-26");
  assert.ok(result.capabilities.tools);
  assert.equal(result.serverInfo.name, "sinon");
});

test("initialize without a version falls back to the default", async () => {
  const res = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize" }, quoteBackend);
  assert.ok(res);
  assert.equal(
    (res.result as { protocolVersion: string }).protocolVersion,
    DEFAULT_PROTOCOL_VERSION,
  );
});

test("tools/list returns all five tools with input schemas", async () => {
  const res = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, quoteBackend);
  assert.ok(res);
  const tools = (res.result as { tools: { name: string; inputSchema: unknown }[] }).tools;
  assert.equal(tools.length, 5);
  assert.ok(tools.every((t) => typeof t.inputSchema === "object"));
});

test("notifications get no response", async () => {
  const res = await handleMcpMessage(
    { jsonrpc: "2.0", method: "notifications/initialized" },
    quoteBackend,
  );
  assert.equal(res, null);
});

test("an unknown tool is a JSON-RPC invalid-params error", async () => {
  const res = await handleMcpMessage(
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "sinon_nope", arguments: {} } },
    quoteBackend,
  );
  assert.equal(res?.error?.code, -32602);
});

test("invalid tool arguments are rejected before the backend is called", async () => {
  const res = await handleMcpMessage(
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "sinon_quote", arguments: { endpoint: "not-a-url" } },
    },
    quoteBackend,
  );
  assert.equal(res?.error?.code, -32602);
});

test("POST /mcp dispatches a tools/call through the app", async () => {
  const app = mcpRoutes({ call: quoteBackend });
  const res = await app.request("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "sinon_quote", arguments: { endpoint: "https://bot.example/api" } },
    }),
  });
  assert.equal(res.status, 200);
  const payload = (await res.json()) as { result: { content: { text: string }[] } };
  assert.ok(payload.result.content[0]?.text.includes("quotes"));
});

test("POST /mcp answers a lone notification with 202 and no body", async () => {
  const app = mcpRoutes({ call: quoteBackend });
  const res = await app.request("/mcp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
  });
  assert.equal(res.status, 202);
});

test("GET /mcp declines the server stream", async () => {
  const app = mcpRoutes({ call: quoteBackend });
  const res = await app.request("/mcp");
  assert.equal(res.status, 405);
});
