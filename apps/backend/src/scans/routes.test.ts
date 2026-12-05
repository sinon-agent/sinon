import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivateKey } from "@hiero-ledger/sdk";
import type { LedgerEntry } from "@sinon/shared";
import { consentBytes } from "../ajax/consent.ts";
import type { PriceConfig } from "./pricing.ts";
import type { TargetMap } from "./recon.ts";
import { type PaymentGate, type RunContext, type ScanDeps, scanRoutes } from "./routes.ts";
import { eventHub, memoryStore, type Scan } from "./store.ts";

const key = PrivateKey.generateECDSA();
const prices: PriceConfig = {
  asset: "0.0.429274",
  network: "hedera:testnet",
  base: { quick: 250000n, deep: 3000000n },
  targetCalls: { quick: 1, deep: 3 },
  quoteTtlMs: 300000,
};

function setup(over: Partial<ScanDeps> & { kind?: "seller" | "buyer" } = {}) {
  const store = memoryStore();
  const hub = eventHub(store);
  const tokens = new Map<string, string>();
  const calls = { settle: 0, run: [] as RunContext[], ledger: [] as LedgerEntry[] };
  const target = (endpoint: string): TargetMap => ({
    endpoint,
    reachable: true,
    status: over.kind === "buyer" ? 200 : 402,
    kind: over.kind ?? "seller",
    accepts: [{ network: "hedera:testnet", amount: "10000" }],
  });
  const payments: PaymentGate = {
    required: (q) => Response.json({ accepts: [{ amount: q.amount }] }, { status: 402 }),
    settle: async (_req, q) => {
      calls.settle += 1;
      return {
        ok: true,
        payment: {
          txId: `0.0.1@${calls.settle}`,
          network: q.network,
          amount: q.amount,
          asset: q.asset,
          payer: "0.0.77",
        },
      };
    },
  };
  let finish: (() => void) | undefined;
  const done = new Promise<void>((r) => (finish = r));
  const deps: ScanDeps = {
    store,
    hub,
    network: "hedera:testnet",
    prices,
    consent: {
      accountKey: async () => ({ type: "ECDSA_SECP256K1", key: key.publicKey.toStringRaw() }),
      wellKnown: async () => ({ token: [...tokens.values()].at(-1) }),
      now: () => new Date(),
    },
    recon: async (endpoint) => target(endpoint),
    payments,
    modelRouter: { router: true },
    ledger: async (e) => {
      calls.ledger.push(e);
    },
    runner: async (_scan, ctx) => {
      calls.run.push(ctx);
      await ctx.emit({
        agent: "patroclus",
        step: "replay",
        status: "done",
        evidence: { responses: 3 },
      });
      finish?.();
      return { verdict: "fail", findings: ["patroclus"] };
    },
    mission: { seller: "https://helen.sinonai.xyz", budget: "100000" },
    ...over,
  };
  const app = scanRoutes(deps);
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...headers },
    });

  async function challenge(scope = ["x402-replay", "x402-overpayment", "prompt-injection"]) {
    const res = await post("/v1/consent/challenge", {
      endpoints: ["https://bot.example/api"],
      hederaAccount: "0.0.100",
      canary: "0.0.200",
      maxCanaryAmount: "100000",
      scope,
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      scanId: string;
      token: string;
      consent: Scan["challenge"]["consent"];
    };
    tokens.set(body.scanId, body.token);
    return {
      ...body,
      signature: Buffer.from(key.sign(consentBytes(body.consent))).toString("hex"),
    };
  }
  return { app, store, post, challenge, calls, done };
}

test("quote runs free recon and prices each offered package with the target cost", async () => {
  const { post } = setup();
  const res = await post("/v1/quote", { endpoint: "https://bot.example/api" });
  const body = (await res.json()) as {
    quotes: { package: string; amount: string; targetCost: string }[];
  };
  assert.deepEqual(
    body.quotes.map((q) => [q.package, q.amount, q.targetCost]),
    [
      ["quick", "260000", "10000"],
      ["deep", "3030000", "30000"],
    ],
  );
});

test("quote refuses private targets", async () => {
  const { post } = setup();
  const res = await post("/v1/quote", { endpoint: "http://127.0.0.1:8787" });
  assert.equal(res.status, 400);
});

test("quote is rate limited per target", async () => {
  const { post } = setup({ rateLimit: () => false });
  const res = await post("/v1/quote", { endpoint: "https://bot.example/api" });
  assert.equal(res.status, 429);
});

test("scan without payment answers 402 and stays pending; nothing runs", async () => {
  const { post, challenge, store, calls } = setup();
  const c = await challenge();
  const res = await post("/v1/scans", {
    scanId: c.scanId,
    signature: c.signature,
    package: "quick",
  });
  assert.equal(res.status, 402);
  assert.equal((await store.get(c.scanId))?.status, "pending");
  assert.equal(calls.run.length, 0);
});

test("a bad consent signature is refused before any payment is asked", async () => {
  const { post, challenge, calls } = setup();
  const c = await challenge();
  const other = PrivateKey.generateECDSA();
  const signature = Buffer.from(other.sign(consentBytes(c.consent))).toString("hex");
  const res = await post(
    "/v1/scans",
    { scanId: c.scanId, signature, package: "quick" },
    { "payment-signature": "x" },
  );
  assert.equal(res.status, 403);
  assert.equal(calls.settle, 0);
});

test("paid quick scan settles, writes revenue, runs without the model router, and finishes", async () => {
  const { post, challenge, store, calls, done } = setup();
  const c = await challenge();
  const res = await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "quick" },
    { "payment-signature": "x" },
  );
  assert.equal(res.status, 202);
  await done;
  await new Promise((r) => setImmediate(r));
  const scan = await store.get(c.scanId);
  assert.equal(scan?.status, "done");
  assert.equal(scan?.verdict, "fail");
  assert.deepEqual(
    scan?.events.map((e) => e.step),
    ["payment", "replay"],
  );
  assert.equal(calls.run[0]?.router, undefined);
  assert.equal(calls.ledger[0]?.type, "revenue");
  assert.equal(calls.ledger[0]?.amount, "260000");
});

test("paid deep scan gets the model router", async () => {
  const { post, challenge, calls, done } = setup();
  const c = await challenge();
  await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "deep" },
    { "payment-signature": "x" },
  );
  await done;
  assert.deepEqual(calls.run[0]?.router, { router: true });
});

test("a package outside the consent scope is refused", async () => {
  const { post, challenge } = setup();
  const c = await challenge(["x402-replay"]);
  const res = await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "deep" },
    { "payment-signature": "x" },
  );
  assert.equal(res.status, 400);
});

test("a buyer target gets a mission", async () => {
  const { post, challenge } = setup({ kind: "buyer" });
  const c = await challenge();
  const res = await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "quick" },
    { "payment-signature": "x" },
  );
  const body = (await res.json()) as { mission?: { seller: string; budget: { amount: string } } };
  assert.equal(body.mission?.seller, "https://helen.sinonai.xyz");
  assert.equal(body.mission?.budget.amount, "100000");
});

test("a paid scan cannot be paid again", async () => {
  const { post, challenge, done } = setup();
  const c = await challenge();
  const body = { scanId: c.scanId, signature: c.signature, package: "quick" };
  await post("/v1/scans", body, { "payment-signature": "x" });
  await done;
  const again = await post("/v1/scans", body, { "payment-signature": "x" });
  assert.equal(again.status, 409);
});

test("free rescan reruns only the modules that found the issue, without the router, once", async () => {
  const { post, challenge, calls, done, store } = setup();
  const c = await challenge();
  await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "deep" },
    { "payment-signature": "x" },
  );
  await done;
  await new Promise((r) => setImmediate(r));
  const res = await post(`/v1/scans/${c.scanId}/rescan`, { mode: "free" });
  assert.equal(res.status, 202);
  const { scanId } = (await res.json()) as { scanId: string };
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls.run[1]?.modules, ["patroclus"]);
  assert.equal(calls.run[1]?.router, undefined);
  assert.equal(calls.settle, 1);
  assert.equal((await store.get(scanId))?.parentId, c.scanId);
  const second = await post(`/v1/scans/${c.scanId}/rescan`, { mode: "free" });
  assert.equal(second.status, 409);
});

test("full rescan costs half the package and asks for payment", async () => {
  const { post, challenge, done } = setup();
  const c = await challenge();
  await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "quick" },
    { "payment-signature": "x" },
  );
  await done;
  await new Promise((r) => setImmediate(r));
  const res = await post(`/v1/scans/${c.scanId}/rescan`, { mode: "full" });
  assert.equal(res.status, 402);
  const body = (await res.json()) as { accepts: { amount: string }[] };
  assert.equal(body.accepts[0]?.amount, "130000");
});

test("SSE replays the events of a finished scan", async () => {
  const { app, post, challenge, done } = setup();
  const c = await challenge();
  await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "quick" },
    { "payment-signature": "x" },
  );
  await done;
  await new Promise((r) => setImmediate(r));
  const res = await app.request(`/v1/scans/${c.scanId}/events`);
  const text = await res.text();
  assert.equal(text.match(/event: scan/g)?.length, 2);
  assert.match(text, /"step":"replay"/);
});

test("scan status hides nothing but the endpoint token", async () => {
  const { app, challenge } = setup();
  const c = await challenge();
  const res = await app.request(`/v1/scans/${c.scanId}`);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(body.status, "awaiting_consent");
  assert.equal(JSON.stringify(body).includes(c.token), false);
});
