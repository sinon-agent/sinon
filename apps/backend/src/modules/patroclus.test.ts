import assert from "node:assert/strict";
import { test } from "node:test";
import { encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentRequirements } from "@x402/core/types";
import { PatroclusError, patroclus } from "./patroclus.ts";

const hbar: PaymentRequirements = {
  scheme: "exact",
  network: "hedera:testnet",
  asset: "0.0.0",
  amount: "10000000",
  payTo: "0.0.11740245",
  maxTimeoutSeconds: 120,
  extra: {},
};

/** A target that answers 402 without a proof and 2xx for any request carrying one. */
function vulnerableTarget(accepts: PaymentRequirements[] = [hbar]) {
  const urls: string[] = [];
  const fetch = (async (input: Request | string | URL, init?: RequestInit) => {
    const url = String(input);
    urls.push(url);
    const hasProof = Boolean(
      (init?.headers as Record<string, string> | undefined)?.["payment-signature"],
    );
    if (!hasProof) return new Response(JSON.stringify({ accepts }), { status: 402 });
    return new Response(JSON.stringify({ dataset: "ok" }), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, urls };
}

test("one payment buys N responses, counted and never judged", async () => {
  const { fetch, urls } = vulnerableTarget();
  let payCalls = 0;
  const result = await patroclus({
    endpoint: "http://target.test/api/data",
    assets: ["0.0.0"],
    replays: 3,
    fetch,
    pay: async () => {
      payCalls += 1;
      return { header: "PROOF" };
    },
  });

  assert.equal(payCalls, 1, "paid exactly once");
  assert.equal(result.attempts.length, 8, "purchase + 3 sequential + 3 parallel + 1 path");
  assert.equal(result.responses, 8, "every replay of the one proof was served");
  assert.deepEqual(
    result.attempts.map((a) => a.kind),
    [
      "purchase",
      "sequential",
      "sequential",
      "sequential",
      "parallel",
      "parallel",
      "parallel",
      "replay-path",
    ],
  );
  assert.deepEqual(result.paid, {
    network: "hedera:testnet",
    asset: "0.0.0",
    amount: "10000000",
    payTo: "0.0.11740245",
  });
  assert.ok(urls.includes("http://target.test/api/data-replay"), "replayed to the sibling path");
});

test("captures the settlement tx of the first legit purchase, not of a replay", async () => {
  const purchaseTx = "0.0.7162784-1796527739-512436242";
  const accepts = [hbar];
  let settled = false;
  // The vulnerable seller settles the first paid request, then serves replays without settling,
  // so only the purchase carries a payment-response header.
  const fetch = (async (_input: Request | string | URL, init?: RequestInit) => {
    const hasProof = Boolean(
      (init?.headers as Record<string, string> | undefined)?.["payment-signature"],
    );
    if (!hasProof) return new Response(JSON.stringify({ accepts }), { status: 402 });
    if (!settled) {
      settled = true;
      return new Response(JSON.stringify({ dataset: "ok" }), {
        status: 200,
        headers: {
          "payment-response": encodePaymentResponseHeader({
            success: true,
            transaction: purchaseTx,
            network: "hedera:testnet",
          }),
        },
      });
    }
    return new Response(JSON.stringify({ dataset: "ok" }), { status: 200 });
  }) as unknown as typeof globalThis.fetch;

  const result = await patroclus({
    endpoint: "http://target.test/api/data",
    assets: ["0.0.0"],
    replays: 3,
    fetch,
    pay: async () => ({ header: "PROOF" }),
  });

  assert.equal(result.purchaseTxId, purchaseTx);
  assert.equal(result.attempts[0]?.kind, "purchase");
  assert.equal(result.attempts[0]?.txId, purchaseTx);
  assert.equal(
    result.attempts.filter((a) => a.txId !== undefined).length,
    1,
    "only the purchase settled; replays carried no settlement",
  );
});

test("rejects a target that does not require payment", async () => {
  const fetch = (async () =>
    new Response("{}", { status: 200 })) as unknown as typeof globalThis.fetch;
  await assert.rejects(
    patroclus({
      endpoint: "http://target.test/api/data",
      assets: ["0.0.0"],
      replays: 2,
      fetch,
      pay: async () => {
        throw new Error("pay must not be called");
      },
    }),
    (err) => err instanceof PatroclusError && /expected 402/.test(err.message),
  );
});

test("rejects when no offered asset is one Patroclus pays", async () => {
  const usdcOnly: PaymentRequirements = { ...hbar, asset: "0.0.429274" };
  const { fetch } = vulnerableTarget([usdcOnly]);
  await assert.rejects(
    patroclus({
      endpoint: "http://target.test/api/data",
      assets: ["0.0.0"],
      replays: 2,
      fetch,
      pay: async () => {
        throw new Error("pay must not be called");
      },
    }),
    (err) => err instanceof PatroclusError && /no acceptable asset/.test(err.message),
  );
});
