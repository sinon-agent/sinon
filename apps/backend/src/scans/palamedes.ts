import { type Lane, type LedgerEntry, type Network, Package } from "@sinon/shared";

/**
 * Palamedes: price, per-scan budget, treasury mode and refund, all derived live from the ledger
 * and quotes. No dollar threshold is hardcoded; config holds ratios only. Every function here is
 * pure and takes its ledger data injected, so the rules are tested without a network.
 *
 * The companion piece is `buildAccepts` in `@sinon/x402`, which turns a `TreasuryState` into 402
 * payment options. `treasuryState` below produces exactly that shape, so the accepts builder can
 * consume Palamedes' decision without any extra glue.
 */

export type Mode = "normal" | "hemat" | "shutdown";

/** Kept structurally equal to `TreasuryState` in `@sinon/x402` accepts.ts (Axel). */
export interface TreasuryState {
  mode: Mode;
  /** Inference Wallet on Base can cover the next AI scan (B >= B_CRITICAL). */
  inferenceFunded: boolean;
  /** HBAR is below HBAR_MIN, so HBAR payments are preferred to refill gas. */
  hbarLow: boolean;
}

/**
 * Ratios and count policies only. Dollar thresholds are computed from these over live figures.
 * Basis points carry fractional ratios as integers so the math stays bigint (10000 = 1x = 100%).
 */
export interface PalamedesConfig {
  /** Settled scans of a package needed before its p95 cost is trusted; below this, the base price. */
  minScans: number;
  /** p95 cost multiplier for the dynamic price term, in basis points (MARKUP; 30000 = 3x). */
  markupBps: number;
  /** Share of the price paid that one scan may spend in total (MAX_COST_RATIO; 4000 = 40%). */
  maxCostRatioBps: number;
  /** RUNS_LOW: Base inference balance is low below this many scans' worth of p95 cost. */
  runsLow: number;
  /** RUNS_TARGET: a bridge refills Base up to this many scans' worth. */
  runsTarget: number;
  /** RUNS_RESERVE: Hedera USDC held back for this many target purchases. */
  runsReserve: number;
}

/** Reads the ratios from the environment; every value has a sane default and is a ratio or count. */
export function palamedesConfig(
  env: Record<string, string | undefined> = process.env,
): PalamedesConfig {
  return {
    minScans: Number(env.PALAMEDES_MIN_SCANS ?? 5),
    markupBps: Number(env.MARKUP_BPS ?? 30000),
    maxCostRatioBps: Number(env.MAX_COST_RATIO_BPS ?? 4000),
    runsLow: Number(env.RUNS_LOW ?? 5),
    runsTarget: Number(env.RUNS_TARGET ?? 25),
    runsReserve: Number(env.RUNS_RESERVE ?? 10),
  };
}

export interface PackageCost {
  package: Package;
  /** Scans counted (capped at the window). */
  count: number;
  /** Median and 95th percentile of per-scan cost, atomic units, by nearest rank. */
  p50: bigint;
  p95: bigint;
}

export interface CostStatsOptions {
  lane: Lane;
  /** Asset ids counted as USDC-denominated cost. HBAR network fees are left out on purpose. */
  costAssets: ReadonlySet<string>;
  /** Most recent scans per package to measure over (RUNS window). Default 20. */
  window?: number;
}

function parsePackage(purpose: string): Package | null {
  const match = /^scan:(.+)$/.exec(purpose);
  const name = match?.[1];
  return name && (Package.options as readonly string[]).includes(name) ? (name as Package) : null;
}

function percentile(sorted: bigint[], p: number): bigint {
  if (sorted.length === 0) return 0n;
  const rank = Math.ceil((p / 100) * sorted.length);
  const index = Math.min(Math.max(rank, 1), sorted.length) - 1;
  return sorted[index] as bigint;
}

/**
 * Per-package cost distribution from the ledger: for each settled scan, sum its cost lines in the
 * counted assets, keep the most recent `window` scans of each package, and take p50/p95 by nearest
 * rank. A scan appears only once it has a counted cost line, so in-flight scans are not read as 0.
 */
export function costStats(
  entries: LedgerEntry[],
  opts: CostStatsOptions,
): Map<Package, PackageCost> {
  const window = opts.window ?? 20;
  const pkgOf = new Map<string, Package>();
  const cost = new Map<string, bigint>();
  const seen = new Map<string, string>();

  for (const e of entries) {
    if (e.lane !== opts.lane || !e.scanId) continue;
    if (e.type === "revenue") {
      const pkg = parsePackage(e.purpose);
      if (pkg) pkgOf.set(e.scanId, pkg);
    }
    if (e.type === "cost" && e.asset && e.amount && opts.costAssets.has(e.asset)) {
      cost.set(e.scanId, (cost.get(e.scanId) ?? 0n) + BigInt(e.amount));
      const prev = seen.get(e.scanId);
      if (!prev || e.ts > prev) seen.set(e.scanId, e.ts);
    }
  }

  const byPackage = new Map<Package, { scanId: string; ts: string; cost: bigint }[]>();
  for (const [scanId, c] of cost) {
    const pkg = pkgOf.get(scanId);
    if (!pkg) continue;
    const list = byPackage.get(pkg) ?? [];
    list.push({ scanId, ts: seen.get(scanId) ?? "", cost: c });
    byPackage.set(pkg, list);
  }

  const out = new Map<Package, PackageCost>();
  for (const [pkg, list] of byPackage) {
    const recent = list.sort((a, b) => a.ts.localeCompare(b.ts)).slice(-window);
    const sorted = recent.map((s) => s.cost).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    out.set(pkg, {
      package: pkg,
      count: sorted.length,
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
    });
  }
  return out;
}

/**
 * 402 price for a package: `max(base, p95 x MARKUP) + target cost`. With fewer than `minScans` of
 * history the p95 term is dropped and the price is `base + target cost`, matching the static quote.
 */
export function effectivePrice(
  input: { base: bigint; targetCost: bigint; stat?: PackageCost },
  cfg: PalamedesConfig,
): bigint {
  const trusted = input.stat && input.stat.count >= cfg.minScans;
  const dynamic = trusted ? ((input.stat as PackageCost).p95 * BigInt(cfg.markupBps)) / 10000n : 0n;
  const floor = input.base > dynamic ? input.base : dynamic;
  return floor + input.targetCost;
}

/** Total a single scan may spend (inference plus target purchases) = price paid x MAX_COST_RATIO. */
export function scanBudget(pricePaid: bigint, cfg: PalamedesConfig): bigint {
  return (pricePaid * BigInt(cfg.maxCostRatioBps)) / 10000n;
}

export interface Thresholds {
  /** RUNS_LOW x p95: below this the Base inference balance is low. */
  bLow: bigint;
  /** RUNS_TARGET x p95: a bridge refills Base up to here. */
  bTarget: bigint;
  /** The cost to run the next AI scan; below this, saving mode. */
  bCritical: bigint;
}

/**
 * Live Base-side thresholds from p95 cost and the ratios. `nextScanQuote` is the probe quote when
 * the ledger has no p95 yet. These feed both the mode decision and the bridge trigger (Axel).
 */
export function thresholds(
  input: { p95: bigint; nextScanQuote: bigint },
  cfg: PalamedesConfig,
): Thresholds {
  return {
    bLow: input.p95 * BigInt(cfg.runsLow),
    bTarget: input.p95 * BigInt(cfg.runsTarget),
    bCritical: input.nextScanQuote,
  };
}

export interface TreasuryInputs {
  /** Inference Wallet USDC balance on Base, atomic units. */
  baseBalance: bigint;
  /** HBAR gas balance, tinybars. */
  hbarBalance: bigint;
  /** B_CRITICAL: cost to run the next AI scan (p95 inference or the probe quote). */
  bCritical: bigint;
  /** HBAR_MIN computed live from gas and bridge fees, tinybars. */
  hbarMin: bigint;
  /** The daily spend cap has been passed; stop taking new orders. */
  dailyCapExceeded: boolean;
  /** Cost to finish the already accepted queue; shutdown when Base cannot cover it. */
  queueCost?: bigint;
}

/**
 * The treasury signal `buildAccepts` consumes. Shutdown when the daily cap is passed or Base cannot
 * finish the accepted queue; saving mode when Base cannot cover the next AI scan; normal otherwise.
 * `inferenceFunded` and `hbarLow` are read straight off the live balances against the live thresholds.
 */
export function treasuryState(inp: TreasuryInputs): TreasuryState {
  const starved = inp.queueCost !== undefined && inp.baseBalance < inp.queueCost;
  let mode: Mode = "normal";
  if (inp.dailyCapExceeded || starved) mode = "shutdown";
  else if (inp.baseBalance < inp.bCritical) mode = "hemat";
  return {
    mode,
    inferenceFunded: inp.baseBalance >= inp.bCritical,
    hbarLow: inp.hbarBalance < inp.hbarMin,
  };
}

/**
 * HCS ledger line for a mode change, or null when the mode is unchanged so the caller writes
 * nothing. Writing it is non-fatal and left to the caller; this only shapes the entry.
 */
export function modeEntry(
  change: { from?: Mode; to: Mode },
  ctx: { lane: Lane; network: Network; ts: string },
): LedgerEntry | null {
  if (change.from === change.to) return null;
  return {
    v: 1,
    type: "mode",
    lane: ctx.lane,
    network: ctx.network,
    purpose: `mode:${change.to}`,
    mode: change.to,
    ts: ctx.ts,
  };
}

/**
 * Refund owed on a stopped scan (design 2.3). Full when the target was unreachable at recon, since
 * nothing was spent yet; otherwise the price paid minus what already went out, floored at zero so a
 * scan that overspent its price never pays a negative refund.
 */
export function refundAmount(input: {
  pricePaid: bigint;
  spent: bigint;
  unreachableAtRecon: boolean;
}): bigint {
  if (input.unreachableAtRecon) return input.pricePaid;
  const net = input.pricePaid - input.spent;
  return net > 0n ? net : 0n;
}
