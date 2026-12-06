import assert from "node:assert/strict";
import { test } from "node:test";
import { SINON_TOOLS, TOOL_BY_NAME, type ToolCallContext } from "./tools.ts";

interface Seen {
  method: string;
  path: string;
  body: unknown;
  payment: string | null;
}

/**
 * A fake of the backend HTTP app. It records every request the tools make and answers from a table
 * keyed by `METHOD path`. The record is how a test proves a free tool only ever touches a free
 * route and never a path that would run a model.
 */
function fakeBackend(routes: Record<string, (req: Request, body: unknown) => Response>) {
  const seen: Seen[] = [];
  const call: ToolCallContext["call"] = async (req) => {
    const url = new URL(req.url);
    const body =
      req.method === "POST"
        ? await req
            .clone()
            .json()
            .catch(() => null)
        : null;
    seen.push({
      method: req.method,
      path: url.pathname,
      body,
      payment: req.headers.get("x-payment"),
    });
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    return handler(req, body);
  };
  return { call, seen };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

test("every tool is registered by name", () => {
  assert.deepEqual(SINON_TOOLS.map((t) => t.name).sort(), [
    "sinon_quote",
    "sinon_report",
    "sinon_scan",
    "sinon_status",
    "sinon_verdict",
  ]);
  assert.equal(TOOL_BY_NAME.size, 5);
});

test("sinon_quote maps to POST /v1/quote and never touches a scan route", async () => {
  const { call, seen } = fakeBackend({
    "POST /v1/quote": (_r, body) =>
      json(200, { target: { endpoint: (body as { endpoint: string }).endpoint }, quotes: [] }),
  });
  const out = await TOOL_BY_NAME.get("sinon_quote")!.handler(
    { endpoint: "https://bot.example/api" },
    { call },
  );
  assert.equal(out.kind, "result");
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0]?.path, "/v1/quote");
  // A free tool only hits the free route; nothing it did could reach a paid scan run.
  assert.ok(seen.every((s) => s.path === "/v1/quote"));
});

test("sinon_scan with no scanId returns the consent challenge and does not start a scan", async () => {
  const { call, seen } = fakeBackend({
    "POST /v1/consent/challenge": () =>
      json(200, {
        scanId: "sc_1",
        consent: { scanId: "sc_1" },
        token: "tok",
        wellKnown: ["https://bot.example/.well-known/sinon.json"],
      }),
  });
  const out = await TOOL_BY_NAME.get("sinon_scan")!.handler(
    {
      endpoint: "https://bot.example/api",
      hederaAccount: "0.0.100",
      canary: "0.0.101",
      maxCanaryAmount: "100000",
      scope: ["x402-replay"],
      package: "quick",
    },
    { call },
  );
  assert.equal(out.kind, "result");
  const payload = JSON.parse(out.kind === "result" ? out.result.content[0]!.text : "{}");
  assert.equal(payload.step, "consent");
  assert.equal(payload.scanId, "sc_1");
  assert.ok(seen.every((s) => s.path === "/v1/consent/challenge"));
});

test("sinon_scan asks for payment and does not run the scan when the route answers 402", async () => {
  const { call, seen } = fakeBackend({
    "POST /v1/scans": () =>
      json(402, { error: "payment required" }, { "payment-required": "pr-header" }),
  });
  const out = await TOOL_BY_NAME.get("sinon_scan")!.handler(
    { scanId: "sc_1", signature: "0xsig", package: "quick" },
    { call },
  );
  assert.equal(out.kind, "payment");
  if (out.kind === "payment") {
    assert.equal((out.data as { scanId: string }).scanId, "sc_1");
    assert.equal((out.data as { paymentRequired: string }).paymentRequired, "pr-header");
  }
  // The scan route was asked once and refused; nothing ran past settlement.
  assert.deepEqual(
    seen.map((s) => s.path),
    ["/v1/scans"],
  );
  assert.equal(seen[0]?.payment, null, "no payment was forwarded on the first call");
});

test("sinon_scan forwards the x402 payment and returns the scanId once settled", async () => {
  const { call, seen } = fakeBackend({
    "POST /v1/scans": () =>
      json(
        202,
        {
          scanId: "sc_1",
          status: "running",
          payment: { txId: "0.0.5@1" },
          mission: { instruction: "buy one dataset" },
        },
        { "payment-response": "resp-header" },
      ),
  });
  const out = await TOOL_BY_NAME.get("sinon_scan")!.handler(
    { scanId: "sc_1", signature: "0xsig", package: "deep" },
    { call, payment: "paid-blob" },
  );
  assert.equal(out.kind, "result");
  if (out.kind === "result") {
    assert.equal(out.result._meta?.["x402/payment-response"], "resp-header");
    const payload = JSON.parse(out.result.content[0]!.text);
    assert.equal(payload.scanId, "sc_1");
    assert.equal(payload.mission.instruction, "buy one dataset");
  }
  assert.equal(seen[0]?.payment, "paid-blob", "the client payment rode the x-payment header");
});

test("sinon_status reads the scan and reports progress", async () => {
  const { call, seen } = fakeBackend({
    "GET /v1/scans/sc_1": () =>
      json(200, { id: "sc_1", status: "running", package: "quick", events: [{ step: "recon" }] }),
  });
  const out = await TOOL_BY_NAME.get("sinon_status")!.handler({ scanId: "sc_1" }, { call });
  assert.equal(out.kind, "result");
  const payload = JSON.parse(out.kind === "result" ? out.result.content[0]!.text : "{}");
  assert.equal(payload.status, "running");
  assert.deepEqual(
    seen.map((s) => `${s.method} ${s.path}`),
    ["GET /v1/scans/sc_1"],
  );
});

test("sinon_report returns the verdict and report of a finished scan", async () => {
  const { call } = fakeBackend({
    "GET /v1/scans/sc_1": () =>
      json(200, {
        id: "sc_1",
        status: "done",
        verdict: "fail",
        findings: ["patroclus"],
        report: { ok: true },
      }),
  });
  const out = await TOOL_BY_NAME.get("sinon_report")!.handler({ scanId: "sc_1" }, { call });
  const payload = JSON.parse(out.kind === "result" ? out.result.content[0]!.text : "{}");
  assert.equal(payload.verdict, "fail");
  assert.deepEqual(payload.findings, ["patroclus"]);
});

test("sinon_report hands the ordering agent the readable Deep report", async () => {
  const { call } = fakeBackend({
    "GET /v1/scans/sc_2": () =>
      json(200, {
        id: "sc_2",
        status: "done",
        verdict: "fail",
        findings: ["patroclus"],
        report: { report: { summary: "Replay proven." }, markdown: "# Scan report sc_2\n" },
      }),
  });
  const out = await TOOL_BY_NAME.get("sinon_report")!.handler({ scanId: "sc_2" }, { call });
  const payload = JSON.parse(out.kind === "result" ? out.result.content[0]!.text : "{}");
  assert.equal(payload.summary, "Replay proven.");
  assert.match(payload.markdown, /^# Scan report sc_2/);
});

test("sinon_verdict reads the live ENS and gate verdict route", async () => {
  const { call, seen } = fakeBackend({
    "GET /v1/verdict/achilles.sinonai.eth": () =>
      json(200, { name: "achilles.sinonai.eth", isSafe: false, status: "fail" }),
  });
  const out = await TOOL_BY_NAME.get("sinon_verdict")!.handler(
    { name: "achilles.sinonai.eth" },
    { call },
  );
  const payload = JSON.parse(out.kind === "result" ? out.result.content[0]!.text : "{}");
  assert.equal(payload.status, "fail");
  assert.deepEqual(
    seen.map((s) => s.path),
    ["/v1/verdict/achilles.sinonai.eth"],
  );
});
