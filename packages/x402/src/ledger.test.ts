import assert from "node:assert/strict";
import { test } from "node:test";
import { settlementToLedger } from "./ledger.ts";

const requirements = {
  network: "hedera:testnet",
  asset: "0.0.0",
  amount: "1000000",
  payTo: "0.0.11740197",
};

test("a successful settle becomes a revenue line with a HashScan link", () => {
  const entry = settlementToLedger(
    {
      requirements,
      result: {
        success: true,
        transaction: "0.0.7162784@1796448586.681926226",
        payer: "0.0.11740246",
      },
    },
    { purpose: "scan:quick", scanId: "sc_1", ts: "2026-12-05T08:00:00.000Z" },
  );
  assert.deepEqual(entry, {
    v: 1,
    type: "revenue",
    lane: "testnet",
    network: "hedera:testnet",
    txId: "0.0.7162784@1796448586.681926226",
    explorerUrl: "https://hashscan.io/testnet/transaction/0.0.7162784@1796448586.681926226",
    asset: "0.0.0",
    amount: "1000000",
    counterparty: { account: "0.0.11740246" },
    purpose: "scan:quick",
    scanId: "sc_1",
    ts: "2026-12-05T08:00:00.000Z",
  });
});

test("failed settles and non-Hedera networks write nothing", () => {
  assert.equal(
    settlementToLedger(
      { requirements, result: { success: false, transaction: "" } },
      { purpose: "x" },
    ),
    null,
  );
  assert.equal(
    settlementToLedger(
      {
        requirements: { ...requirements, network: "eip155:8453" },
        result: { success: true, transaction: "0x1" },
      },
      { purpose: "x" },
    ),
    null,
  );
});
