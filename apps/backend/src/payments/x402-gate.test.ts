import assert from "node:assert/strict";
import { test } from "node:test";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { Quote } from "../scans/pricing.ts";
import { type X402GateConfig, x402Gate } from "./x402-gate.ts";

const quote: Quote = {
  package: "quick",
  amount: "260000",
  asset: "0.0.429274",
  network: "hedera:testnet",
  targetCost: "10000",
  expiresAt: "2026-12-05T08:05:00Z",
};

function fakeSeller(over: { valid?: boolean; settled?: boolean } = {}) {
  const calls: string[] = [];
  const req = {
    scheme: "exact",
    network: "hedera:testnet",
    asset: "0.0.429274",
    amount: "260000",
    payTo: "0.0.11740197",
    maxTimeoutSeconds: 120,
    extra: {},
  };
  const seller = {
    initialize: async () => {
      calls.push("init");
    },
    buildPaymentRequirementsFromOptions: async (opts: { price: { amount: string } }[]) => {
      calls.push(`build:${opts[0]?.price.amount}`);
      return [req];
    },
    createPaymentRequiredResponse: async (accepts: unknown[], resource: unknown) => ({
      x402Version: 2,
      accepts,
      resource,
    }),
    findMatchingRequirements: (reqs: unknown[]) => reqs[0],
    verifyPayment: async () => {
      calls.push("verify");
      return { isValid: over.valid ?? true, invalidReason: "insufficient_funds" };
    },
    settlePayment: async () => {
      calls.push("settle");
      return {
        success: over.settled ?? true,
        transaction: "0.0.77@1.2",
        payer: "0.0.77",
        network: "hedera:testnet",
      };
    },
  } as unknown as X402GateConfig["seller"];
  return { seller, calls };
}

const paid = (header: string) =>
  new Request("http://x/v1/scans", { headers: { "payment-signature": header } });
const payload = encodePaymentSignatureHeader({
  x402Version: 2,
  accepted: {
    scheme: "exact",
    network: "hedera:testnet",
    asset: "0.0.429274",
    amount: "260000",
    payTo: "0.0.11740197",
    maxTimeoutSeconds: 120,
    extra: {},
  },
  payload: {},
} as never);

test("the 402 carries the quoted USDC price in body and payment-required header", async () => {
  const { seller, calls } = fakeSeller();
  const res = await x402Gate({ network: "hedera:testnet", payTo: "0.0.11740197", seller }).required(
    quote,
    "/v1/scans",
  );
  assert.equal(res.status, 402);
  const header = decodePaymentRequiredHeader(res.headers.get("payment-required") ?? "");
  assert.equal(header.accepts[0]?.amount, "260000");
  assert.deepEqual(calls, ["init", "build:260000"]);
});

test("a valid payment is verified, then settled, and reported with its transaction", async () => {
  const { seller, calls } = fakeSeller();
  const result = await x402Gate({
    network: "hedera:testnet",
    payTo: "0.0.11740197",
    seller,
  }).settle(paid(payload), quote, "/v1/scans");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.payment.txId, "0.0.77@1.2");
    assert.equal(result.payment.amount, "260000");
    assert.ok(result.responseHeader);
  }
  assert.deepEqual(calls.slice(-2), ["verify", "settle"]);
});

test("an invalid payment is never settled", async () => {
  const { seller, calls } = fakeSeller({ valid: false });
  const result = await x402Gate({
    network: "hedera:testnet",
    payTo: "0.0.11740197",
    seller,
  }).settle(paid(payload), quote, "/v1/scans");
  assert.equal(result.ok, false);
  assert.equal(calls.includes("settle"), false);
});

test("a failed settlement is reported as not paid", async () => {
  const { seller } = fakeSeller({ settled: false });
  const result = await x402Gate({
    network: "hedera:testnet",
    payTo: "0.0.11740197",
    seller,
  }).settle(paid(payload), quote, "/v1/scans");
  assert.equal(result.ok, false);
});

test("a garbage header is refused without calling the facilitator", async () => {
  const { seller, calls } = fakeSeller();
  const result = await x402Gate({
    network: "hedera:testnet",
    payTo: "0.0.11740197",
    seller,
  }).settle(paid("%%%"), quote, "/v1/scans");
  assert.equal(result.ok, false);
  assert.equal(calls.includes("verify"), false);
});
