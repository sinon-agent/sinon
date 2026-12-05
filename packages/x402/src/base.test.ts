import assert from "node:assert/strict";
import { test } from "node:test";
import { baseAccepts, usdcToMoney } from "./base.ts";

test("USDC atomic units become exact dollar strings", () => {
  assert.equal(usdcToMoney("3000000"), "$3.000000");
  assert.equal(usdcToMoney("250000"), "$0.250000");
  assert.equal(usdcToMoney(1n), "$0.000001");
});

test("Base option pays the Inference Wallet upfront", () => {
  const a = baseAccepts("eip155:84532", "0x6f7d16e9f4FBF962dc0035332626Fa25733139E2", "10000");
  assert.equal(a.network, "eip155:84532");
  assert.equal(a.price, "$0.010000");
  assert.deepEqual(a.extra, { paymentFlow: "upfront" });
});
