import { TEAM_UNVERIFIED } from "@sinon/hedera";
import type { LedgerEntry } from "@sinon/shared";

/** Answers the team tag for a payer, e.g. `createTeamDirectory(...).teamOf` from @sinon/hedera. */
export type TeamOf = (account: string | undefined) => Promise<string | undefined>;

/** Sync check used while folding totals: is this payer one of our own accounts. */
export type IsTeamAccount = (account: string | undefined) => boolean;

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

interface LaneAcc {
  scans: Set<string>;
  assets: Map<string, AssetTotals>;
}

/**
 * Running ledger totals held in memory. Entries are folded in once; feeding the same entry twice
 * would double-count an asset total, so the caller only ever adds ledger messages it has not added
 * before (oldest first, past the last sequence it saw). `snapshot` is cheap to call per request.
 */
export class LedgerTotals {
  private readonly lanes = new Map<string, LaneAcc>();

  /**
   * `isTeamAccount` excludes revenue whose payer is one of our own accounts even when the line
   * carries no `team` tag (lines written before the tag existed), on top of the tag check.
   */
  add(entries: LedgerEntry[], isTeamAccount: IsTeamAccount = () => false): void {
    for (const e of entries) {
      const own = Boolean(e.counterparty?.team) || isTeamAccount(e.counterparty?.account);
      const laneEntry = this.lanes.get(e.lane) ?? { scans: new Set<string>(), assets: new Map() };
      this.lanes.set(e.lane, laneEntry);

      if (e.type === "revenue" && !own && e.scanId) laneEntry.scans.add(e.scanId);
      if (!e.asset || !e.amount) continue;
      if ((e.type === "revenue" && own) || !["revenue", "cost", "refund"].includes(e.type)) {
        continue;
      }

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
  }

  snapshot(lane?: "testnet" | "mainnet"): LaneSummary[] {
    return [...this.lanes.entries()]
      .filter(([laneName]) => !lane || laneName === lane)
      .map(([laneName, data]) => ({
        lane: laneName as "testnet" | "mainnet",
        scans: data.scans.size,
        byAsset: [...data.assets.values()].sort((a, b) => a.asset.localeCompare(b.asset)),
      }));
  }
}

/**
 * Totals the ledger per lane and per asset. Money stays bigint in the asset's smallest unit, so
 * USDC (6 decimals) and HBAR (8 decimals) are never added together. Revenue from our own test
 * wallets (any entry whose counterparty is tagged `team`) is excluded, matching the rule that
 * Helen and Achilles income is not real revenue. The caller converts each total with `decimals`.
 */
export function summarize(entries: LedgerEntry[], lane?: "testnet" | "mainnet"): LaneSummary[] {
  const totals = new LedgerTotals();
  totals.add(entries);
  return totals.snapshot(lane);
}

/**
 * Asks the live team directory which payer accounts in these entries are ours, and returns a sync
 * predicate the fold uses to drop their revenue. Returns null when the directory cannot be read (a
 * lookup answers `unverified`), so the caller falls back to the tag-only path and answers as is.
 */
export async function teamAccountFilter(
  entries: LedgerEntry[],
  teamOf: TeamOf,
): Promise<IsTeamAccount | null> {
  const payers = [
    ...new Set(
      entries
        .filter((e) => e.type === "revenue" && e.counterparty?.account)
        .map((e) => e.counterparty?.account as string),
    ),
  ];
  const team = new Set<string>();
  for (const account of payers) {
    const tag = await teamOf(account).catch(() => TEAM_UNVERIFIED);
    if (tag === TEAM_UNVERIFIED) return null;
    if (tag) team.add(account);
  }
  return (account) => Boolean(account && team.has(account));
}

/**
 * Totals like `summarize`, but also excludes revenue whose payer the live team directory marks as
 * ours, so revenue lines written before the `team` tag existed are skipped too. A directory that
 * cannot be read falls back to the tag-only totals.
 */
export async function summarizeLive(
  entries: LedgerEntry[],
  teamOf: TeamOf,
  lane?: "testnet" | "mainnet",
): Promise<LaneSummary[]> {
  const isTeam = await teamAccountFilter(entries, teamOf);
  const totals = new LedgerTotals();
  totals.add(entries, isTeam ?? undefined);
  return totals.snapshot(lane);
}
