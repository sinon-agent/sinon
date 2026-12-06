import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assetMoves,
  type MirrorTransaction,
  readAccountTransactions,
  readTransaction,
  toMirrorTxId,
} from "./transactions.ts";

test("toMirrorTxId converts the SDK form and leaves the Mirror Node form alone", () => {
  assert.equal(toMirrorTxId("0.0.5@1700000000.123456789"), "0.0.5-1700000000-123456789");
  assert.equal(toMirrorTxId("0.0.5-1700000000-123456789"), "0.0.5-1700000000-123456789");
});

test("assetMoves nets token and HBAR rows per account", () => {
  const tx: MirrorTransaction = {
    transaction_id: "0.0.1-1-1",
    result: "SUCCESS",
    transfers: [
      { account: "0.0.9", amount: -50 },
      { account: "0.0.3", amount: 50 },
    ],
    token_transfers: [
      { token_id: "0.0.429274", account: "0.0.7", amount: -100 },
      { token_id: "0.0.429274", account: "0.0.8", amount: 100 },
      { token_id: "0.0.1111", account: "0.0.8", amount: 999 },
    ],
  };
  const usdc = assetMoves(tx, "0.0.429274");
  assert.equal(usdc.get("0.0.7"), -100n);
  assert.equal(usdc.get("0.0.8"), 100n);
  assert.equal(assetMoves(tx, "0.0.0").get("0.0.9"), -50n);
});

test("Mirror Node reads return null when the node is down or answers non-2xx", async () => {
  const down = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  const bad = (async () => new Response("nope", { status: 503 })) as typeof fetch;
  assert.equal(await readTransaction("hedera:testnet", "0.0.1-1-1", down), null);
  assert.equal(await readTransaction("hedera:testnet", "0.0.1-1-1", bad), null);
  assert.equal(
    await readAccountTransactions("hedera:testnet", "0.0.1", "2026-12-06T00:00:00Z", down),
    null,
  );
  assert.equal(
    await readAccountTransactions("hedera:testnet", "0.0.1", "2026-12-06T00:00:00Z", bad),
    null,
  );
});

test("readAccountTransactions keeps only successful transactions", async () => {
  const ok = (async () =>
    Response.json({
      transactions: [
        { transaction_id: "a", result: "SUCCESS" },
        { transaction_id: "b", result: "INSUFFICIENT_TOKEN_BALANCE" },
      ],
    })) as typeof fetch;
  const txs = await readAccountTransactions("hedera:testnet", "0.0.1", "2026-12-06T00:00:00Z", ok);
  assert.deepEqual(
    txs?.map((t) => t.transaction_id),
    ["a"],
  );
});
