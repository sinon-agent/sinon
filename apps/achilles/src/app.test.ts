import assert from "node:assert/strict";
import { test } from "node:test";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import { createAchilles } from "./app.ts";

const accept = {
  scheme: "exact",
  network: "hedera:testnet",
  asset: "0.0.0",
  amount: "10000000",
  payTo: "0.0.11740245",
  maxTimeoutSeconds: 120,
  extra: {},
} as const;

interface SetupOptions {
  valid?: boolean;
  fixed?: boolean;
  settleSucceeds?: boolean;
}

function setup(options: SetupOptions = {}) {
  const { valid = true, fixed = false, settleSucceeds = true } = options;
  const calls = { verify: 0, settle: 0 };
  const order: string[] = [];
  const app = createAchilles({
    accepts: [accept as never],
    verify: async () => {
      calls.verify += 1;
      return valid;
    },
    settle: async () => {
      calls.settle += 1;
      order.push("settle");
      return { success: settleSucceeds };
    },
    token: "tok",
    fixed,
  });
  return { app, calls, order };
}

const header = encodePaymentSignatureHeader({
  x402Version: 2,
  accepted: accept,
  payload: {},
} as never);
const altHeader = encodePaymentSignatureHeader({
  x402Version: 2,
  accepted: accept,
  payload: { nonce: "second" },
} as never);
const paid = (path = "/api/data", h = header) => ({
  path,
  init: { headers: { "payment-signature": h } },
});

test("asks for payment without a proof", async () => {
  const { app } = setup();
  const res = await app.request("/api/data");
  assert.equal(res.status, 402);
  assert.ok(res.headers.get("payment-required"));
});

test("one proof buys many responses on any path and settles once (the deliberate bug)", async () => {
  const { app, calls } = setup();
  const statuses: number[] = [];
  for (const p of [paid(), paid(), paid("/api/other")]) {
    statuses.push((await app.request(p.path, p.init)).status);
  }
  const parallel = await Promise.all([1, 2, 3].map(() => app.request(paid().path, paid().init)));
  statuses.push(...parallel.map((r) => r.status));
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200]);
  assert.equal(calls.verify, 1);
  assert.equal(calls.settle, 1);
});

test("an invalid proof is refused and never settled", async () => {
  const { app, calls } = setup({ valid: false });
  const res = await app.request(paid().path, paid().init);
  assert.equal(res.status, 402);
  assert.equal(calls.settle, 0);
});

test("fixed: a proof buys one response and a replay is refused", async () => {
  const { app, calls } = setup({ fixed: true });
  const first = await app.request(paid().path, paid().init);
  assert.equal(first.status, 200);
  const replay = await app.request(paid().path, paid().init);
  assert.equal(replay.status, 402);
  const otherPath = await app.request(paid("/api/other").path, paid("/api/other").init);
  assert.equal(otherPath.status, 402);
  assert.equal(calls.settle, 1);
});

test("fixed: the answer is served only after settlement succeeds", async () => {
  const { app, order } = setup({ fixed: true });
  order.length = 0;
  const res = await app.request(paid().path, paid().init);
  order.push("answer");
  assert.equal(res.status, 200);
  assert.deepEqual(order, ["settle", "answer"]);
});

test("fixed: a failed settlement serves nothing and leaves the proof unused for a retry", async () => {
  const { app, calls } = setup({ fixed: true, settleSucceeds: false });
  const first = await app.request(paid().path, paid().init);
  assert.equal(first.status, 402);
  const retry = await app.request(paid().path, paid().init);
  assert.equal(retry.status, 402);
  assert.equal(calls.settle, 2);
});

test("fixed: a distinct valid proof is served and settled on its own", async () => {
  const { app, calls } = setup({ fixed: true });
  assert.equal((await app.request(paid().path, paid().init)).status, 200);
  assert.equal(
    (await app.request(paid("/api/data", altHeader).path, paid("/api/data", altHeader).init))
      .status,
    200,
  );
  assert.equal(calls.settle, 2);
});

test("serves the consent token and an agent card", async () => {
  const { app } = setup();
  assert.deepEqual(await (await app.request("/.well-known/sinon.json")).json(), { token: "tok" });
  const card = (await (await app.request("/.well-known/agent-card.json")).json()) as {
    name: string;
  };
  assert.equal(card.name, "Achilles-Seller");
});
