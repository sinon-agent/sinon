import { type HederaNetwork, hashscanTx, isHederaNetwork } from "@sinon/hedera";
import type { LedgerEntry } from "@sinon/shared";
import type { x402ResourceServer } from "@x402/core/server";

export interface SettledPayment {
  requirements: { network: string; asset: string; amount: string; payTo: string };
  result: { success: boolean; transaction: string; payer?: string; amount?: string };
}

export interface RevenueContext {
  purpose: string;
  scanId?: string;
  ts?: string;
}

/** Turns a successful Hedera settlement into the `revenue` ledger line, or null if it failed. */
export function settlementToLedger(
  payment: SettledPayment,
  context: RevenueContext,
): LedgerEntry | null {
  const { requirements, result } = payment;
  if (!result.success || !isHederaNetwork(requirements.network)) return null;
  const network: HederaNetwork = requirements.network;
  return {
    v: 1,
    type: "revenue",
    lane: network === "hedera:mainnet" ? "mainnet" : "testnet",
    network,
    txId: result.transaction,
    explorerUrl: hashscanTx(network, result.transaction),
    asset: requirements.asset,
    amount: result.amount ?? requirements.amount,
    counterparty: result.payer ? { account: result.payer } : undefined,
    purpose: context.purpose,
    scanId: context.scanId,
    ts: context.ts ?? new Date().toISOString(),
  };
}

/**
 * Writes a revenue line for every successful settle. `describe` names the purchase from the
 * settled requirements (e.g. the package bought). Write errors are reported, never swallowed.
 */
export function recordRevenue(
  server: x402ResourceServer,
  describe: (payment: SettledPayment) => RevenueContext,
  write: (entry: LedgerEntry) => Promise<unknown>,
  onError: (error: unknown) => void = (error) => console.error("ledger write failed", error),
): x402ResourceServer {
  return server.onAfterSettle(async (ctx) => {
    const payment = ctx as unknown as SettledPayment;
    const entry = settlementToLedger(payment, describe(payment));
    if (entry) await write(entry).catch(onError);
  });
}
