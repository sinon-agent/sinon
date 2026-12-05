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

function setup(valid = true) {
  const calls = { verify: 0, settle: 0 };
  const app = createAchilles({
    accepts: [accept as never],
    verify: async () => {
      calls.verify += 1;
      return valid;
    },
    settle: async () => {
      calls.settle += 1;
    },
    token: "tok",
  });
  return { app, calls };
}

const header = encodePaymentSignatureHeader({
  x402Version: 2,
  accepted: accept,
  payload: {},
} as never);
const paid = (path = "/api/data") => ({ path, init: { headers: { "payment-signature": header } } });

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
  const { app, calls } = setup(false);
  const res = await app.request(paid().path, paid().init);
  assert.equal(res.status, 402);
  assert.equal(calls.settle, 0);
});

test("serves the consent token and an agent card", async () => {
  const { app } = setup();
  assert.deepEqual(await (await app.request("/.well-known/sinon.json")).json(), { token: "tok" });
  const card = (await (await app.request("/.well-known/agent-card.json")).json()) as {
    name: string;
  };
  assert.equal(card.name, "Achilles-Seller");
});
