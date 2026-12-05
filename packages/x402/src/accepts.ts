import type { HederaNetwork } from "@sinon/hedera";
import { AI_PACKAGES, type Package } from "@sinon/shared";
import type { PaymentOption } from "@x402/core/http";
import { type BaseNetwork, baseAccepts } from "./base.ts";
import { hederaAccepts } from "./seller.ts";

export type Mode = "normal" | "hemat" | "shutdown";

/**
 * What Palamedes decided from live balances and quotes. Thresholds are computed there (ratios over
 * live costs); this function only turns the decision into payment options.
 */
export interface TreasuryState {
  mode: Mode;
  /** Inference Wallet on Base can cover the next AI scan (B >= B_CRITICAL). */
  inferenceFunded: boolean;
  /** HBAR is below HBAR_MIN, so HBAR payments are preferred to refill gas. */
  hbarLow: boolean;
}

export interface AcceptsInput {
  pkg: Package;
  hedera: { network: HederaNetwork; payTo: string };
  base?: { network: BaseNetwork; payTo: `0x${string}` };
  /** Locked quote: USDC atomic units, plus an HBAR alternative in tinybars for code-only packages. */
  price: { usdc: string; hbarTinybar?: string };
  treasury: TreasuryState;
}

export type AcceptsResult =
  | { open: true; accepts: PaymentOption[] }
  | { open: false; reason: "free" | "shutdown" | "saving-mode" };

/**
 * Payment options for one locked quote, in preference order.
 * - Free packages take no payment.
 * - Shutdown takes no new orders.
 * - Code-only packages: USDC on Hedera, then HBAR; HBAR first while gas is low.
 * - AI packages: USDC on Hedera only while the Inference Wallet is funded and the mode is normal;
 *   USDC on Base stays open because it lands directly in the Inference Wallet.
 */
export function buildAccepts({ pkg, hedera, base, price, treasury }: AcceptsInput): AcceptsResult {
  if (pkg === "recon" || pkg === "rescan-free") return { open: false, reason: "free" };
  if (treasury.mode === "shutdown") return { open: false, reason: "shutdown" };

  const isAi = (AI_PACKAGES as readonly string[]).includes(pkg);
  if (!isAi) {
    const options = hederaAccepts(hedera.network, hedera.payTo, price);
    return { open: true, accepts: treasury.hbarLow ? [...options].reverse() : options };
  }

  const accepts: PaymentOption[] = [];
  if (treasury.mode === "normal" && treasury.inferenceFunded) {
    accepts.push(...hederaAccepts(hedera.network, hedera.payTo, { usdc: price.usdc }));
  }
  if (base) accepts.push(baseAccepts(base.network, base.payTo, price.usdc));
  return accepts.length ? { open: true, accepts } : { open: false, reason: "saving-mode" };
}
