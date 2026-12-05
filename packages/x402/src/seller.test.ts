import assert from "node:assert/strict";
import { test } from "node:test";
import { HBAR, USDC } from "./assets.ts";
import { hederaAccepts } from "./seller.ts";

test("USDC is offered first and every option settles upfront", () => {
  const accepts = hederaAccepts("hedera:testnet", "0.0.11740197", {
    usdc: "250000",
    hbarTinybar: "10000000",
  });
  assert.deepEqual(
    accepts.map((a) => (a.price as { asset: string }).asset),
    [USDC["hedera:testnet"], HBAR],
  );
  for (const a of accepts) {
    assert.equal(a.scheme, "exact");
    assert.equal(a.payTo, "0.0.11740197");
    assert.deepEqual(a.extra, { paymentFlow: "upfront" });
  }
});

test("HBAR is only offered when priced", () => {
  assert.equal(hederaAccepts("hedera:mainnet", "0.0.1", { usdc: "1" }).length, 1);
});
