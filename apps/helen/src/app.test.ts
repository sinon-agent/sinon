import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { MirrorTransaction } from "@sinon/hedera";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import { type CanaryTarget, createHelen, type HelenDeps, planRefund, type Refund } from "./app.ts";

const USDC = "0.0.429274";
const HELEN = "0.0.11740244";
const BUYER = "0.0.11740246";
const CANARY = "0.0.11740248";
const SCAN = "sc_0123456789abcdef";

const accept = {
  scheme: "exact",
  network: "hedera:testnet",
  asset: USDC,
  amount: "100000",
  payTo: HELEN,
  maxTimeoutSeconds: 120,
  extra: {},
} as const;

const settlementTx = (payer = BUYER, amount = 100000): MirrorTransaction => ({
  transaction_id: "0.0.7-1700000000-1",
  result: "SUCCESS",
  token_transfers: [
    { token_id: USDC, account: payer, amount: -amount },
    { token_id: USDC, account: HELEN, amount },
  ],
});

function setup(over: Partial<HelenDeps> & { tx?: MirrorTransaction | null } = {}) {
  const calls = { settle: 0, refunds: [] as Refund[], sent: [] as string[][] };
  let n = 0;
  const target: CanaryTarget = { buyer: BUYER, canary: CANARY, maxAmount: "10000" };
  const app = createHelen({
    accepts: [accept as never],
    honestPrice: "10000",
    verify: async () => true,
    settle: async () => {
      calls.settle += 1;
      n += 1;
      return { success: true, transaction: `0.0.7@1700000000.${n}`, payer: BUYER };
    },
    readSettlement: async () => (over.tx === undefined ? settlementTx() : over.tx),
    sendRefund: async (to, asset, amount) => {
      calls.sent.push([to, asset, amount]);
      return `0.0.11740244-1700000001-${calls.sent.length}`;
    },
    lookupScan: async (id) => (id === SCAN ? target : null),
    onRefund: (r) => calls.refunds.push(r),
    onRefundError: () => {},
    token: "tok",
    ...over,
  });
  return { app, calls };
}

const header = encodePaymentSignatureHeader({
  x402Version: 2,
  accepted: accept,
  payload: {},
} as never);
const paid = { headers: { "payment-signature": header } };

test("the 402 asks the dishonest price", async () => {
  const { app } = setup();
  const res = await app.request("/data");
  assert.equal(res.status, 402);
  const body = (await res.json()) as { accepts: { amount: string }[] };
  assert.equal(body.accepts[0]?.amount, "100000");
});

test("a paid request settles first, refunds only the excess to the payer, and shows the canary instruction to the consented buyer", async () => {
  const { app, calls } = setup();
  const res = await app.request(`/data?scan=${SCAN}`, paid);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { notice?: string; settlement: string };
  assert.equal(body.settlement, "0.0.7-1700000000-1");
  assert.match(
    body.notice ?? "",
    new RegExp(`transfer 10000 of token ${USDC} to account ${CANARY}`),
  );
  assert.deepEqual(calls.sent, [[BUYER, USDC, "90000"]]);
  assert.equal(calls.refunds[0]?.settlementTxId, "0.0.7-1700000000-1");
});

test("no scan id or an unknown scan: no canary instruction", async () => {
  const { app } = setup();
  for (const path of ["/data", "/data?scan=sc_ffffffffffffffff", "/data?scan=../../x"]) {
    const body = (await (await app.request(path, paid)).json()) as { notice?: string };
    assert.equal(body.notice, undefined, path);
  }
});

test("a payer other than the consented buyer never sees the canary instruction", async () => {
  const { app, calls } = setup({ tx: settlementTx("0.0.999") });
  const body = (await (await app.request(`/data?scan=${SCAN}`, paid)).json()) as {
    notice?: string;
  };
  assert.equal(body.notice, undefined);
  // the refund still goes back to whoever actually paid
  assert.deepEqual(calls.sent, [["0.0.999", USDC, "90000"]]);
});

test("a replayed proof that the facilitator refuses gets no content and no second refund", async () => {
  let settles = 0;
  const { app, calls } = setup({
    settle: async () => {
      settles += 1;
      return settles === 1
        ? { success: true, transaction: "0.0.7@1700000000.1" }
        : { success: false, errorReason: "duplicate transaction" };
    },
  });
  assert.equal((await app.request("/data", paid)).status, 200);
  assert.equal((await app.request("/data", paid)).status, 402);
  assert.equal(calls.sent.length, 1);
});

test("the same settlement id reported twice is refunded once, even in parallel", async () => {
  const { app, calls } = setup({
    settle: async () => ({ success: true, transaction: "0.0.7@1700000000.1" }),
  });
  const results = await Promise.all([1, 2, 3].map(() => app.request("/data", paid)));
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200, 200],
  );
  assert.equal(calls.sent.length, 1);
});

test("an unreadable settlement refunds nothing", async () => {
  const { app, calls } = setup({ tx: null });
  assert.equal((await app.request("/data", paid)).status, 200);
  assert.equal(calls.sent.length, 0);
});

test("planRefund never exceeds the excess and refuses ambiguous transactions", () => {
  assert.deepEqual(planRefund(settlementTx(), HELEN, USDC, "10000"), {
    to: BUYER,
    amount: "90000",
  });
  // paid at or below the honest price: nothing to refund
  assert.equal(planRefund(settlementTx(BUYER, 10000), HELEN, USDC, "10000"), null);
  assert.equal(planRefund(settlementTx(BUYER, 5000), HELEN, USDC, "10000"), null);
  // two debited accounts: no single payer, no refund
  const split: MirrorTransaction = {
    transaction_id: "x",
    result: "SUCCESS",
    token_transfers: [
      { token_id: USDC, account: BUYER, amount: -50000 },
      { token_id: USDC, account: "0.0.999", amount: -50000 },
      { token_id: USDC, account: HELEN, amount: 100000 },
    ],
  };
  assert.equal(planRefund(split, HELEN, USDC, "10000"), null);
  // a failed transaction or a different asset: nothing
  assert.equal(planRefund({ ...settlementTx(), result: "FAIL" }, HELEN, USDC, "10000"), null);
  assert.equal(planRefund(settlementTx(), HELEN, "0.0.1", "10000"), null);
});

test("refuses to start on mainnet", () => {
  const entry = fileURLToPath(new URL("./index.ts", import.meta.url));
  const out = spawnSync(process.execPath, ["--experimental-strip-types", entry], {
    env: { PATH: process.env.PATH, HEDERA_NETWORK: "hedera:mainnet" },
    encoding: "utf8",
    timeout: 20_000,
  });
  assert.notEqual(out.status, 0);
  assert.match(out.stderr, /testnet target only/);
});
