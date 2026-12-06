import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerEntry } from "@sinon/shared";
import {
  type CostStatsOptions,
  costStats,
  effectivePrice,
  modeEntry,
  type PalamedesConfig,
  palamedesConfig,
  refundAmount,
  scanBudget,
  thresholds,
  treasuryState,
} from "./palamedes.ts";

const USDC = "0.0.429274";
const BASE_USDC = "0.0.456858";
const HBAR = "0.0.0";

const cfg: PalamedesConfig = {
  minScans: 3,
  markupBps: 30000,
  maxCostRatioBps: 4000,
  runsLow: 5,
  runsTarget: 25,
  runsReserve: 10,
};

const opts: CostStatsOptions = {
  lane: "testnet",
  costAssets: new Set([USDC, BASE_USDC]),
};

const line = (over: Partial<LedgerEntry>): LedgerEntry => ({
  v: 1,
  type: "cost",
  lane: "testnet",
  network: "hedera:testnet",
  purpose: "x",
  ts: "2026-12-05T00:00:00.000Z",
  ...over,
});

/** One revenue line plus one cost line for a scan of the given package and cost. */
function scan(scanId: string, pkg: string, cost: bigint, ts: string): LedgerEntry[] {
  return [
    line({ type: "revenue", purpose: `scan:${pkg}`, scanId, asset: USDC, amount: "9999999", ts }),
    line({
      type: "cost",
      purpose: "inference:agent402",
      scanId,
      asset: BASE_USDC,
      amount: cost.toString(),
      ts,
    }),
  ];
}

test("palamedesConfig reads ratios with defaults", () => {
  const c = palamedesConfig({ MARKUP_BPS: "25000" });
  assert.equal(c.markupBps, 25000);
  assert.equal(c.maxCostRatioBps, 4000);
  assert.equal(c.runsTarget, 25);
});

test("costStats takes p95 from the ledger across scans", () => {
  const entries = [
    ...scan("s1", "deep", 100n, "2026-12-01T00:00:00.000Z"),
    ...scan("s2", "deep", 200n, "2026-12-02T00:00:00.000Z"),
    ...scan("s3", "deep", 300n, "2026-12-03T00:00:00.000Z"),
    ...scan("s4", "deep", 400n, "2026-12-04T00:00:00.000Z"),
  ];
  const stat = costStats(entries, opts).get("deep");
  assert.ok(stat);
  assert.equal(stat?.count, 4);
  // nearest rank over [100,200,300,400]: p95 index = ceil(0.95*4)-1 = 3, p50 index = ceil(0.5*4)-1 = 1
  assert.equal(stat?.p95, 400n);
  assert.equal(stat?.p50, 200n);
});

test("costStats keeps only the most recent window per package", () => {
  const entries = [
    ...scan("s1", "deep", 1000n, "2026-12-01T00:00:00.000Z"),
    ...scan("s2", "deep", 10n, "2026-12-02T00:00:00.000Z"),
    ...scan("s3", "deep", 20n, "2026-12-03T00:00:00.000Z"),
  ];
  const stat = costStats(entries, { ...opts, window: 2 }).get("deep");
  assert.equal(stat?.count, 2);
  // window drops the oldest (1000), leaving [10,20]
  assert.equal(stat?.p95, 20n);
});

test("costStats ignores HBAR fees, other lanes, and in-flight scans", () => {
  const entries = [
    ...scan("s1", "deep", 100n, "2026-12-01T00:00:00.000Z"),
    line({
      type: "cost",
      purpose: "hcs-fee",
      scanId: "s1",
      asset: HBAR,
      amount: "500000",
      ts: "2026-12-01T00:00:01.000Z",
    }),
    line({
      type: "revenue",
      purpose: "scan:deep",
      scanId: "s2",
      asset: USDC,
      amount: "3000000",
      ts: "2026-12-02T00:00:00.000Z",
    }),
    ...scan("s3", "deep", 100n, "2026-12-03T00:00:00.000Z").map((e) => ({
      ...e,
      lane: "mainnet" as const,
      network: "hedera:mainnet" as const,
    })),
  ];
  const stat = costStats(entries, opts).get("deep");
  // only s1 counts: s1 HBAR fee excluded (kept at 100), s2 has no cost line, s3 is mainnet
  assert.equal(stat?.count, 1);
  assert.equal(stat?.p95, 100n);
});

test("effectivePrice uses p95 x markup when data is enough and it beats base", () => {
  const stat = { package: "deep" as const, count: 5, p50: 100n, p95: 200n };
  // 200 * 30000 / 10000 = 600; max(base 500, 600) + target 50 = 650
  assert.equal(effectivePrice({ base: 500n, targetCost: 50n, stat }, cfg), 650n);
});

test("effectivePrice keeps base as a floor when p95 is low", () => {
  const stat = { package: "deep" as const, count: 5, p50: 1n, p95: 2n };
  // dynamic 2*3 = 6 < base 3000000; floor stays base
  assert.equal(effectivePrice({ base: 3000000n, targetCost: 0n, stat }, cfg), 3000000n);
});

test("effectivePrice falls back to base when the ledger is thin", () => {
  const stat = { package: "deep" as const, count: 2, p50: 999n, p95: 999n };
  // count < minScans (3): dynamic term dropped
  assert.equal(effectivePrice({ base: 3000000n, targetCost: 100n, stat }, cfg), 3000100n);
  assert.equal(effectivePrice({ base: 3000000n, targetCost: 100n }, cfg), 3000100n);
});

test("scanBudget is the price paid times MAX_COST_RATIO", () => {
  // 3_000_000 * 4000 / 10000 = 1_200_000 (40%)
  assert.equal(scanBudget(3000000n, cfg), 1200000n);
});

test("thresholds scale p95 by the run ratios", () => {
  const t = thresholds({ p95: 200n, nextScanQuote: 150n }, cfg);
  assert.equal(t.bLow, 1000n); // 5 * 200
  assert.equal(t.bTarget, 5000n); // 25 * 200
  assert.equal(t.bCritical, 150n);
});

test("treasuryState moves normal -> hemat -> shutdown as Base balance falls", () => {
  const stable = { hbarBalance: 100n, bCritical: 1000n, hbarMin: 10n, dailyCapExceeded: false };

  const normal = treasuryState({ ...stable, baseBalance: 1000n });
  assert.equal(normal.mode, "normal");
  assert.equal(normal.inferenceFunded, true);

  const hemat = treasuryState({ ...stable, baseBalance: 999n });
  assert.equal(hemat.mode, "hemat");
  assert.equal(hemat.inferenceFunded, false);

  const shutdownQueue = treasuryState({ ...stable, baseBalance: 999n, queueCost: 2000n });
  assert.equal(shutdownQueue.mode, "shutdown");

  const shutdownCap = treasuryState({ ...stable, baseBalance: 5000n, dailyCapExceeded: true });
  assert.equal(shutdownCap.mode, "shutdown");
});

test("treasuryState flags low HBAR against the live minimum", () => {
  const base = { baseBalance: 5000n, bCritical: 1000n, dailyCapExceeded: false };
  assert.equal(treasuryState({ ...base, hbarBalance: 5n, hbarMin: 10n }).hbarLow, true);
  assert.equal(treasuryState({ ...base, hbarBalance: 10n, hbarMin: 10n }).hbarLow, false);
});

test("modeEntry emits only on a real change", () => {
  const ctx = {
    lane: "testnet" as const,
    network: "hedera:testnet" as const,
    ts: "2026-12-05T00:00:00.000Z",
  };
  assert.equal(modeEntry({ from: "normal", to: "normal" }, ctx), null);
  const entry = modeEntry({ from: "normal", to: "hemat" }, ctx);
  assert.equal(entry?.type, "mode");
  assert.equal(entry?.mode, "hemat");
  assert.equal(entry?.purpose, "mode:hemat");
});

test("refundAmount is full at recon, otherwise price minus spend, floored at zero", () => {
  assert.equal(
    refundAmount({ pricePaid: 3000000n, spent: 500000n, unreachableAtRecon: true }),
    3000000n,
  );
  assert.equal(
    refundAmount({ pricePaid: 3000000n, spent: 500000n, unreachableAtRecon: false }),
    2500000n,
  );
  assert.equal(refundAmount({ pricePaid: 1000n, spent: 4000n, unreachableAtRecon: false }), 0n);
});
