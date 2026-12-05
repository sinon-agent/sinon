import type { Package } from "@sinon/shared";
import type { TargetMap } from "./recon.ts";

export interface PriceConfig {
  asset: string;
  network: string;
  /** Base price per package in the asset's smallest unit. */
  base: Partial<Record<Package, bigint>>;
  /** Paid calls to the target each package makes, charged at the target's own 402 price. */
  targetCalls: Partial<Record<Package, number>>;
  quoteTtlMs: number;
}

export interface Quote {
  package: Package;
  amount: string;
  asset: string;
  network: string;
  targetCost: string;
  expiresAt: string;
}

/**
 * Package price = base + target cost. The p95 cost and markup term (Palamedes, D11) replaces the
 * base once the ledger has enough scans. The target cost uses the cheapest accept on our network.
 */
export function quote(
  pkg: Package,
  target: TargetMap,
  cfg: PriceConfig,
  now = new Date(),
): Quote | null {
  const base = cfg.base[pkg];
  if (base === undefined) return null;
  const amounts = target.accepts
    .filter((a) => a.network === cfg.network && a.amount && /^\d+$/.test(a.amount))
    .map((a) => BigInt(a.amount as string));
  const unit = amounts.length ? amounts.reduce((m, a) => (a < m ? a : m)) : 0n;
  const targetCost = unit * BigInt(cfg.targetCalls[pkg] ?? 0);
  return {
    package: pkg,
    amount: (base + targetCost).toString(),
    asset: cfg.asset,
    network: cfg.network,
    targetCost: targetCost.toString(),
    expiresAt: new Date(now.getTime() + cfg.quoteTtlMs).toISOString(),
  };
}

/** A full rescan costs half the package; a free rescan costs nothing. */
export function rescanQuote(original: Quote): Quote {
  return { ...original, package: "rescan-full", amount: (BigInt(original.amount) / 2n).toString() };
}
