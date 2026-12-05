import assert from "node:assert/strict";
import { test } from "node:test";
import type { Address } from "viem";
import { createRateLimit } from "../ajax/rate-limit.ts";
import {
  classifyPayment,
  type GuardedPayDeps,
  guardedPayRoutes,
  type PayOutcome,
  type TargetName,
} from "./guarded-pay.ts";

const ACHILLES = "0xca5f37b0957520461a59c3d54b615cf9de7addae" as Address;
const VERIFIED = "0x668108151962a073cacccc2a00b27f7dbad523d1" as Address;

interface Body {
  network: string;
  results: {
    target: TargetName;
    address: string;
    outcome: string;
    txHash?: string;
    reason?: string;
    explorerUrl?: string;
  }[];
}

/** A fake wallet: it blocks the unverified Achilles-Seller and pays the verified seller. */
const fakePay = async (to: Address): Promise<PayOutcome> =>
  to === ACHILLES
    ? { outcome: "blocked", reason: "TargetNotVerified" }
    : {
        outcome: "paid",
        txHash: "0xpaid",
        explorerUrl: "https://hashscan.io/testnet/transaction/0xpaid",
      };

function app(over: Partial<GuardedPayDeps> = {}) {
  const deps: GuardedPayDeps = {
    network: "hedera:testnet",
    targets: { "achilles-seller": ACHILLES, verified: VERIFIED },
    pay: fakePay,
    ...over,
  };
  return guardedPayRoutes(deps);
}

const post = (deps: Partial<GuardedPayDeps>, body: unknown, headers: Record<string, string> = {}) =>
  app(deps).request("/v1/demo/guarded-pay", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });

test("an unverified target is blocked with the revert reason, nothing moves", async () => {
  const res = await post({}, { target: "achilles-seller" });
  assert.equal(res.status, 200);
  const body = (await res.json()) as Body;
  assert.equal(body.results.length, 1);
  assert.equal(body.results[0]?.outcome, "blocked");
  assert.equal(body.results[0]?.reason, "TargetNotVerified");
  assert.equal(body.results[0]?.target, "achilles-seller");
});

test("a verified target is paid and returns a tx hash", async () => {
  const res = await post({}, { target: "verified" });
  const body = (await res.json()) as Body;
  assert.equal(body.results[0]?.outcome, "paid");
  assert.equal(body.results[0]?.txHash, "0xpaid");
});

test("with no target it runs both so one call shows blocked against allowed", async () => {
  const res = await post({}, {});
  const body = (await res.json()) as Body;
  assert.deepEqual(
    body.results.map((r: { target: TargetName; outcome: string }) => [r.target, r.outcome]),
    [
      ["achilles-seller", "blocked"],
      ["verified", "paid"],
    ],
  );
});

test("mainnet is refused", async () => {
  const res = await post({ network: "hedera:mainnet" }, { target: "verified" });
  assert.equal(res.status, 403);
});

test("503 when the demo wallet is not configured", async () => {
  const res = await post({ pay: undefined }, { target: "verified" });
  assert.equal(res.status, 503);
});

test("503 when the requested target is not configured", async () => {
  const res = await post({ targets: { "achilles-seller": ACHILLES } }, { target: "verified" });
  assert.equal(res.status, 503);
});

test("the rate limit answers 429 once the window is spent", async () => {
  const deps = { rateLimit: createRateLimit({ limit: 1, windowMs: 60_000 }) };
  const first = await post(deps, { target: "verified" });
  assert.equal(first.status, 200);
  const second = await post(deps, { target: "verified" });
  assert.equal(second.status, 429);
});

test("the global hourly cap blocks the next call even when the caller changes its header", async () => {
  const deps = {
    trustProxy: true,
    globalLimit: createRateLimit({ limit: 1, windowMs: 60_000 }).bind(null, "guarded-pay"),
  };
  const first = await post(deps, { target: "verified" }, { "x-forwarded-for": "1.1.1.1" });
  assert.equal(first.status, 200);
  // A different source address gets a fresh per-caller budget, but the shared global cap is spent.
  const second = await post(deps, { target: "verified" }, { "x-forwarded-for": "2.2.2.2" });
  assert.equal(second.status, 429);
});

test("x-forwarded-for is ignored without trust_proxy, so rotating it shares one bucket", async () => {
  const deps = { rateLimit: createRateLimit({ limit: 1, windowMs: 60_000 }) };
  const first = await post(deps, { target: "verified" }, { "x-forwarded-for": "1.1.1.1" });
  assert.equal(first.status, 200);
  const second = await post(deps, { target: "verified" }, { "x-forwarded-for": "2.2.2.2" });
  assert.equal(second.status, 429);
});

test("a second target blocked by the global cap does not waste the first target's run", async () => {
  // The global cap allows one call; asking for both must still return the first's result, not 429.
  const deps = { globalLimit: createRateLimit({ limit: 1, windowMs: 60_000 }).bind(null, "g") };
  const res = await post(deps, {});
  assert.equal(res.status, 200);
  const body = (await res.json()) as Body;
  assert.equal(body.results.length, 1);
  assert.equal(body.results[0]?.target, "achilles-seller");
});

test("a failing send is reported as an error per target, not a 500 that loses other results", async () => {
  const pay = async (to: Address): Promise<PayOutcome> => {
    if (to === VERIFIED) throw new Error("rpc down");
    return { outcome: "blocked", reason: "TargetNotVerified" };
  };
  const res = await post({ pay }, {});
  assert.equal(res.status, 200);
  const body = (await res.json()) as Body;
  assert.deepEqual(
    body.results.map((r) => [r.target, r.outcome]),
    [
      ["achilles-seller", "blocked"],
      ["verified", "error"],
    ],
  );
});

test("classifyPayment never calls a reverted or balance-unchanged tx paid", () => {
  const base = { amount: 10n, txHash: "0xabc", explorerUrl: "https://x/0xabc" };
  assert.equal(
    classifyPayment({ status: "reverted", before: 0n, after: 0n, ...base }).outcome,
    "reverted",
  );
  assert.equal(
    classifyPayment({ status: "success", before: 5n, after: 5n, ...base }).outcome,
    "error",
  );
  assert.equal(
    classifyPayment({ status: "success", before: 5n, after: 15n, ...base }).outcome,
    "paid",
  );
});

test("the response carries only the outcome fields, never the spender key", async () => {
  const res = await post({}, {});
  const text = await res.text();
  assert.ok(!text.toLowerCase().includes("private"));
  const body = JSON.parse(text);
  const allowed = ["target", "address", "outcome", "txHash", "explorerUrl", "reason"];
  // Only these fields ever leave the endpoint; no key, account id or signer material among them.
  for (const result of body.results) {
    for (const field of Object.keys(result)) {
      assert.ok(allowed.includes(field), `unexpected field in response: ${field}`);
    }
  }
});
