import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerEntry } from "@sinon/shared";
import { decimalsFor, summarize } from "./summary.ts";

const base = { v: 1 as const, ts: "2026-12-05T00:00:00.000Z", purpose: "x" };
const USDC = "0.0.456858";
const HBAR = "0.0.0";

const entry = (over: Partial<LedgerEntry>): LedgerEntry =>
  ({
    ...base,
    type: "revenue",
    lane: "mainnet",
    network: "hedera:mainnet",
    ...over,
  }) as LedgerEntry;

test("revenue, cost and refund are totalled per asset without mixing decimals", () => {
  const [mainnet] = summarize([
    entry({ type: "revenue", asset: USDC, amount: "3000000", scanId: "s1" }),
    entry({ type: "revenue", asset: USDC, amount: "250000", scanId: "s2" }),
    entry({ type: "cost", asset: HBAR, amount: "10000000" }),
    entry({ type: "refund", asset: USDC, amount: "250000" }),
  ]);
  assert.equal(mainnet?.scans, 2);
  const usdc = mainnet?.byAsset.find((a) => a.asset === USDC);
  assert.deepEqual(usdc, {
    asset: USDC,
    decimals: 6,
    revenue: "3250000",
    cost: "0",
    refund: "250000",
  });
  const hbar = mainnet?.byAsset.find((a) => a.asset === HBAR);
  assert.deepEqual(hbar, { asset: HBAR, decimals: 8, revenue: "0", cost: "10000000", refund: "0" });
});

test("revenue from our own test wallets (counterparty.team) is excluded from revenue and scan count", () => {
  const [mainnet] = summarize([
    entry({
      type: "revenue",
      asset: USDC,
      amount: "3000000",
      scanId: "real",
      counterparty: { account: "0.0.9" },
    }),
    entry({
      type: "revenue",
      asset: USDC,
      amount: "9999999",
      scanId: "achilles",
      counterparty: { account: "0.0.11740245", team: "sinon" },
    }),
  ]);
  assert.equal(mainnet?.scans, 1);
  assert.equal(mainnet?.byAsset[0]?.revenue, "3000000");
});

test("lanes are separated and can be filtered", () => {
  const all = summarize([
    entry({ lane: "mainnet", network: "hedera:mainnet", asset: USDC, amount: "1", scanId: "a" }),
    entry({
      lane: "testnet",
      network: "hedera:testnet",
      asset: "0.0.429274",
      amount: "2",
      scanId: "b",
    }),
  ]);
  assert.equal(all.length, 2);
  const [mainnet] = summarize(
    [
      entry({ lane: "mainnet", network: "hedera:mainnet", asset: USDC, amount: "1", scanId: "a" }),
      entry({
        lane: "testnet",
        network: "hedera:testnet",
        asset: "0.0.429274",
        amount: "2",
        scanId: "b",
      }),
    ],
    "mainnet",
  );
  assert.equal(mainnet?.lane, "mainnet");
  assert.equal(summarize([], "mainnet").length, 0);
});

test("unknown assets default to 6 decimals", () => {
  assert.equal(decimalsFor("0.0.999999"), 6);
  assert.equal(decimalsFor("0.0.0"), 8);
});
