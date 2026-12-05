import assert from "node:assert/strict";
import { test } from "node:test";
import type { Address } from "viem";
import { createRateLimit } from "../ajax/rate-limit.ts";
import {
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

const post = (deps: Partial<GuardedPayDeps>, body: unknown) =>
  app(deps).request("/v1/demo/guarded-pay", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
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
