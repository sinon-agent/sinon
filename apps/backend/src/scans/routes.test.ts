import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivateKey } from "@hiero-ledger/sdk";
import type { LedgerEntry } from "@sinon/shared";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import { consentBytes } from "../ajax/consent.ts";
import { type X402GateConfig, x402Gate } from "../payments/x402-gate.ts";
import type { PriceConfig } from "./pricing.ts";
import type { TargetMap } from "./recon.ts";
import { type PaymentGate, type RunContext, type ScanDeps, scanRoutes } from "./routes.ts";
import { eventHub, memoryStore, type Scan, type ScanStore } from "./store.ts";

/** Polls the in-memory store until a scan reaches a terminal state. */
async function waitDone(store: ScanStore, id: string): Promise<Scan> {
  for (let i = 0; i < 100; i++) {
    const s = await store.get(id);
    if (s?.status === "done" || s?.status === "failed") return s;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error(`scan ${id} did not finish`);
}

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
    resolveDns: async () => ["93.184.216.34"],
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

for (const address of ["127.0.0.1", "10.0.0.5", "169.254.169.254"]) {
  test(`quote refuses a public name that resolves to ${address} (DNS rebinding)`, async () => {
    const { post } = setup({ resolveDns: async () => [address] });
    const res = await post("/v1/quote", { endpoint: "https://rebind.example/api" });
    assert.equal(res.status, 400);
  });
}

test("quote allows a name that resolves only to a public address", async () => {
  const { post } = setup({ resolveDns: async () => ["93.184.216.34"] });
  const res = await post("/v1/quote", { endpoint: "https://bot.example/api" });
  assert.equal(res.status, 200);
});

test("quote rejects a name that resolves to both a public and a private address", async () => {
  const { post } = setup({ resolveDns: async () => ["93.184.216.34", "10.0.0.5"] });
  const res = await post("/v1/quote", { endpoint: "https://rebind.example/api" });
  assert.equal(res.status, 400);
});

test("ALLOW_PRIVATE_TARGETS lets a private-resolving host through (local demo path)", async () => {
  const { post } = setup({ allowPrivateTargets: true, resolveDns: async () => ["127.0.0.1"] });
  const res = await post("/v1/quote", { endpoint: "https://rebind.example/api" });
  assert.equal(res.status, 200);
});

test("consent challenge refuses a public name that resolves to a private address", async () => {
  const { post } = setup({ resolveDns: async () => ["169.254.169.254"] });
  const res = await post("/v1/consent/challenge", {
    endpoints: ["https://rebind.example/api"],
    hederaAccount: "0.0.100",
    canary: "0.0.200",
    maxCanaryAmount: "100000",
    scope: ["x402-replay"],
  });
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

test("a free rescan cannot be chained off a rescan result, and the budget sits on the root", async () => {
  const { post, challenge, done, store } = setup();
  const c = await challenge();
  await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "deep" },
    { "payment-signature": "x" },
  );
  await done;
  await new Promise((r) => setImmediate(r));
  const first = await post(`/v1/scans/${c.scanId}/rescan`, { mode: "free" });
  assert.equal(first.status, 202);
  const { scanId: childId } = (await first.json()) as { scanId: string };
  await waitDone(store, childId);

  // The free-rescan window is marked on the root, never on the rescan result.
  assert.ok((await store.get(c.scanId))?.freeRescanAt);
  assert.equal((await store.get(childId))?.freeRescanAt, undefined);

  const chained = await post(`/v1/scans/${childId}/rescan`, { mode: "free" });
  assert.equal(chained.status, 409);
  assert.deepEqual(await chained.json(), {
    error: "free rescan already used in the last 30 days",
  });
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

const quick = (c: { scanId: string; signature: string }) => ({
  scanId: c.scanId,
  signature: c.signature,
  package: "quick",
});

test("negative: a wrong .well-known token stops before any payment or job", async () => {
  const { post, challenge, calls } = setup({
    consent: {
      accountKey: async () => ({ type: "ECDSA_SECP256K1", key: key.publicKey.toStringRaw() }),
      wellKnown: async () => ({ token: "not-the-token" }),
      now: () => new Date(),
    },
  });
  const c = await challenge();
  const res = await post("/v1/scans", quick(c), { "payment-signature": "x" });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "consent rejected", reason: "token-mismatch" });
  assert.equal(calls.settle, 0);
  assert.equal(calls.run.length, 0);
});

test("negative: a signature from another key stops before any payment or job", async () => {
  const { post, challenge, calls } = setup();
  const c = await challenge();
  const other = PrivateKey.generateECDSA();
  const signature = Buffer.from(other.sign(consentBytes(c.consent))).toString("hex");
  const res = await post("/v1/scans", { ...quick(c), signature }, { "payment-signature": "x" });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "consent rejected", reason: "bad-signature" });
  assert.equal(calls.settle, 0);
  assert.equal(calls.run.length, 0);
});

test("negative: a target endpoint outside the consent stops before any payment or job", async () => {
  const { post, challenge, calls } = setup({
    recon: async () => ({
      endpoint: "https://elsewhere.example/api",
      reachable: true,
      status: 402,
      kind: "seller",
      accepts: [],
    }),
  });
  const c = await challenge();
  const res = await post("/v1/scans", quick(c), { "payment-signature": "x" });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: "target is outside the consent" });
  assert.equal(calls.settle, 0);
  assert.equal(calls.run.length, 0);
});

test("negative: a payment for the wrong amount is never settled and starts no job", async () => {
  const settled: string[] = [];
  const seller = {
    initialize: async () => {},
    buildPaymentRequirementsFromOptions: async (
      opts: { price: { asset: string; amount: string } }[],
    ) =>
      opts.map((o) => ({
        scheme: "exact",
        network: "hedera:testnet",
        asset: o.price.asset,
        amount: o.price.amount,
        payTo: "0.0.11740197",
        maxTimeoutSeconds: 120,
        extra: {},
      })),
    createPaymentRequiredResponse: async (accepts: unknown[]) => ({ x402Version: 2, accepts }),
    findMatchingRequirements: (
      reqs: { amount: string }[],
      payload: { accepted: { amount: string } },
    ) => reqs.find((r) => r.amount === payload.accepted.amount),
    verifyPayment: async () => ({ isValid: true }),
    settlePayment: async () => {
      settled.push("settle");
      return { success: true, transaction: "0.0.1@1", network: "hedera:testnet" };
    },
  } as unknown as X402GateConfig["seller"];
  const { post, challenge, calls, store } = setup({
    payments: x402Gate({ network: "hedera:testnet", payTo: "0.0.11740197", seller }),
  });
  const c = await challenge();
  const header = encodePaymentSignatureHeader({
    x402Version: 2,
    accepted: {
      scheme: "exact",
      network: "hedera:testnet",
      asset: "0.0.429274",
      amount: "1",
      payTo: "0.0.11740197",
      maxTimeoutSeconds: 120,
      extra: {},
    },
    payload: {},
  } as never);
  const res = await post("/v1/scans", quick(c), { "payment-signature": header });
  assert.equal(res.status, 402);
  assert.deepEqual(await res.json(), { error: "payment does not match the quoted price" });
  assert.equal(settled.length, 0);
  assert.equal(calls.run.length, 0);
  assert.equal((await store.get(c.scanId))?.status, "pending");
});

test("a settled scan tags revenue from a team payer so it is not counted", async () => {
  const { post, challenge, calls, done } = setup({
    teamOf: async (account) => (account === "0.0.77" ? "sinon" : undefined),
  });
  const c = await challenge();
  await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "quick" },
    { "payment-signature": "x" },
  );
  await done;
  assert.equal(calls.ledger[0]?.type, "revenue");
  assert.equal(calls.ledger[0]?.counterparty?.account, "0.0.77");
  assert.equal(calls.ledger[0]?.counterparty?.team, "sinon");
});

test("a settled scan leaves an outside payer untagged", async () => {
  const { post, challenge, calls, done } = setup({
    teamOf: async () => undefined,
  });
  const c = await challenge();
  await post(
    "/v1/scans",
    { scanId: c.scanId, signature: c.signature, package: "quick" },
    { "payment-signature": "x" },
  );
  await done;
  assert.equal(calls.ledger[0]?.counterparty?.account, "0.0.77");
  assert.equal(calls.ledger[0]?.counterparty?.team, undefined);
});

/** Seeds a scan straight into the store, bypassing the consent and payment flow. */
async function seed(
  store: ScanStore,
  id: string,
  over: { payer?: string; targetAccount?: string; createdAt?: string; pkg?: string } = {},
) {
  const scan = await store.create({
    id,
    status: "done",
    ...(over.pkg ? { package: over.pkg as never } : { package: "quick" as never }),
    verdict: "fail",
    target: {
      endpoint: "https://bot.example/api",
      reachable: true,
      kind: "seller",
      accepts: [],
    } as TargetMap,
    challenge: {
      consent: {
        domain: "sinonai.xyz",
        version: "1",
        scanId: id,
        target: {
          hederaAccount: over.targetAccount ?? "0.0.100",
          endpoints: ["https://bot.example/api"],
        },
        scope: ["x402-replay"],
        canary: "0.0.200",
        maxCanaryAmount: "100000",
        network: "hedera:testnet",
        notBefore: "2026-12-01T00:00:00.000Z",
        expiresAt: "2026-12-01T02:00:00.000Z",
      },
      token: "secret-well-known-token",
    } as Scan["challenge"],
    consentVerified: true,
    ...(over.payer
      ? {
          payment: {
            txId: `0.0.1@${id}`,
            payer: over.payer,
            network: "hedera:testnet",
            amount: "260000",
            asset: "0.0.429274",
          },
        }
      : {}),
  } as Parameters<ScanStore["create"]>[0]);
  // create stamps its own createdAt, so force a deterministic one for the ordering assertions.
  if (over.createdAt) await store.update(scan.id, { createdAt: over.createdAt });
  return scan;
}

test("GET /v1/scans lists a wallet's scans by payer and by consent target, newest first", async () => {
  const { app, store } = setup();
  await seed(store, "sc_payer", { payer: "0.0.500", createdAt: "2026-12-01T00:00:00.000Z" });
  await seed(store, "sc_target", {
    payer: "0.0.777",
    targetAccount: "0.0.500",
    createdAt: "2026-12-02T00:00:00.000Z",
  });
  await seed(store, "sc_other", {
    payer: "0.0.901",
    targetAccount: "0.0.900",
    createdAt: "2026-12-03T00:00:00.000Z",
  });

  const res = await app.request("/v1/scans?account=0.0.500");
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    account: string;
    scans: { scanId: string; target: { hederaAccount: string } }[];
  };
  assert.equal(body.account, "0.0.500");
  assert.deepEqual(
    body.scans.map((s) => s.scanId),
    ["sc_target", "sc_payer"],
  );
});

test("GET /v1/scans includes a free rescan that has no payment", async () => {
  const { app, store } = setup();
  await seed(store, "sc_free", { targetAccount: "0.0.600", pkg: "rescan-free" });
  const res = await app.request("/v1/scans?account=0.0.600");
  const body = (await res.json()) as { scans: { scanId: string; package: string }[] };
  assert.deepEqual(
    body.scans.map((s) => [s.scanId, s.package]),
    [["sc_free", "rescan-free"]],
  );
});

test("GET /v1/scans does not list another account's scans", async () => {
  const { app, store } = setup();
  await seed(store, "sc_mine", { payer: "0.0.500" });
  const res = await app.request("/v1/scans?account=0.0.999");
  const body = (await res.json()) as { scans: unknown[] };
  assert.equal(body.scans.length, 0);
});

test("GET /v1/scans never leaks the well-known token", async () => {
  const { app, store } = setup();
  await seed(store, "sc_tok", { payer: "0.0.500" });
  const res = await app.request("/v1/scans?account=0.0.500");
  const text = await res.text();
  assert.ok(!text.includes("secret-well-known-token"));
});

test("GET /v1/scans rejects a missing or malformed account", async () => {
  const { app } = setup();
  assert.equal((await app.request("/v1/scans")).status, 400);
  assert.equal((await app.request("/v1/scans?account=not-an-account")).status, 400);
});
