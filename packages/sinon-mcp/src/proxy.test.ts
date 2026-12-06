import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createProxy,
  type JsonRpcMessage,
  PAYMENT_REQUIRED_CODE,
  requiredAmount,
} from "./proxy.ts";

function fakeFetch(answer: (body: JsonRpcMessage) => { status?: number; body: unknown }) {
  const calls: JsonRpcMessage[] = [];
  const impl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const message = JSON.parse(String(init?.body)) as JsonRpcMessage;
    calls.push(message);
    const { status = 200, body } = answer(message);
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test("forwards a request to the remote and returns the answer", async () => {
  const { impl, calls } = fakeFetch(() => ({
    body: { jsonrpc: "2.0", id: 1, result: { tools: [] } },
  }));
  const proxy = createProxy({ remoteUrl: "https://mcp.example/mcp", fetchImpl: impl });
  const res = await proxy.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.deepEqual(res?.result, { tools: [] });
  assert.equal(calls[0]?.method, "tools/list");
});

test("a notification gets no response relayed back", async () => {
  const { impl } = fakeFetch(() => ({ status: 202, body: null }));
  const proxy = createProxy({ remoteUrl: "https://mcp.example/mcp", fetchImpl: impl });
  const res = await proxy.handle({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(res, null);
});

test("blocks a payment over the MAX_SPEND cap", async () => {
  const { impl } = fakeFetch(() => ({
    body: {
      jsonrpc: "2.0",
      id: 2,
      error: {
        code: PAYMENT_REQUIRED_CODE,
        message: "payment required",
        data: { accepts: [{ amount: "3000000" }] },
      },
    },
  }));
  const proxy = createProxy({
    remoteUrl: "https://mcp.example/mcp",
    fetchImpl: impl,
    maxSpend: 250000n,
  });
  const res = await proxy.handle({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "sinon_scan" },
  });
  assert.equal(res?.error?.code, PAYMENT_REQUIRED_CODE);
  assert.match(res?.error?.message ?? "", /over the MAX_SPEND cap/);
});

test("passes a payment challenge through when within the cap", async () => {
  const { impl } = fakeFetch(() => ({
    body: {
      jsonrpc: "2.0",
      id: 3,
      error: {
        code: PAYMENT_REQUIRED_CODE,
        message: "payment required",
        data: { accepts: [{ amount: "100000" }] },
      },
    },
  }));
  const proxy = createProxy({
    remoteUrl: "https://mcp.example/mcp",
    fetchImpl: impl,
    maxSpend: 250000n,
  });
  const res = await proxy.handle({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "sinon_scan" },
  });
  assert.match(res?.error?.message ?? "", /payment required/);
});

test("requiredAmount reads the first accepts entry or a bare amount", () => {
  assert.equal(
    requiredAmount({
      code: PAYMENT_REQUIRED_CODE,
      message: "",
      data: { accepts: [{ amount: "500" }] },
    }),
    500n,
  );
  assert.equal(
    requiredAmount({ code: PAYMENT_REQUIRED_CODE, message: "", data: { body: { amount: "42" } } }),
    42n,
  );
  assert.equal(requiredAmount({ code: PAYMENT_REQUIRED_CODE, message: "", data: {} }), null);
});
