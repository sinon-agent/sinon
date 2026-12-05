import type { LedgerEntry } from "@sinon/shared";

/** Decimals per asset so atomic amounts can be shown as whole tokens. */
export const ASSET_DECIMALS: Record<string, number> = {
  "0.0.0": 8, // HBAR, tinybars
  "0.0.429274": 6, // USDC testnet
  "0.0.456858": 6, // USDC mainnet
};

/** Assets fall back to 6 decimals (USDC-like) when not listed above. */
export function decimalsFor(asset: string): number {
  return ASSET_DECIMALS[asset] ?? 6;
}

export interface AssetTotals {
  asset: string;
  decimals: number;
  revenue: string;
  cost: string;
  refund: string;
}

export interface LaneSummary {
  lane: "testnet" | "mainnet";
  /** Distinct scans that produced a counted revenue line. */
  scans: number;
  /** Per asset, atomic-unit totals as decimal strings. */
  byAsset: AssetTotals[];
}

/**
 * Totals the ledger per lane and per asset. Money stays bigint in the asset's smallest unit, so
 * USDC (6 decimals) and HBAR (8 decimals) are never added together. Revenue from our own test
 * wallets (any entry whose counterparty is tagged `team`) is excluded, matching the rule that
 * Helen and Achilles income is not real revenue. The caller converts each total with `decimals`.
 */
export function summarize(entries: LedgerEntry[], lane?: "testnet" | "mainnet"): LaneSummary[] {
  const lanes = new Map<string, { scans: Set<string>; assets: Map<string, AssetTotals> }>();

  for (const e of entries) {
    if (lane && e.lane !== lane) continue;
    const own = Boolean(e.counterparty?.team);
    const laneEntry = lanes.get(e.lane) ?? { scans: new Set<string>(), assets: new Map() };
    lanes.set(e.lane, laneEntry);

    if (e.type === "revenue" && !own && e.scanId) laneEntry.scans.add(e.scanId);
    if (!e.asset || !e.amount) continue;
    if ((e.type === "revenue" && own) || !["revenue", "cost", "refund"].includes(e.type)) continue;

    const totals = laneEntry.assets.get(e.asset) ?? {
      asset: e.asset,
      decimals: decimalsFor(e.asset),
      revenue: "0",
      cost: "0",
      refund: "0",
    };
    const key = e.type as "revenue" | "cost" | "refund";
    totals[key] = (BigInt(totals[key]) + BigInt(e.amount)).toString();
    laneEntry.assets.set(e.asset, totals);
  }

  return [...lanes.entries()].map(([laneName, data]) => ({
    lane: laneName as "testnet" | "mainnet",
    scans: data.scans.size,
    byAsset: [...data.assets.values()].sort((a, b) => a.asset.localeCompare(b.asset)),
  }));
}

/** Ledger line as read from the Mirror Node. */
export interface LedgerRecordLike {
  entry: LedgerEntry;
}

export function summarizeRecords(
  records: LedgerRecordLike[],
  lane?: "testnet" | "mainnet",
): LaneSummary[] {
  return summarize(
    records.map((r) => r.entry),
    lane,
  );
}
