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
  /**
   * `counterparty.team` for the payer: set when the payer is one of our own accounts (or the team
   * list could not be read), so readers never count the line as revenue.
   */
  team?: string;
}

/** Answers the team tag for a payer, e.g. `createTeamDirectory(...).teamOf` from @sinon/hedera. */
export type TeamOf = (account: string | undefined) => Promise<string | undefined>;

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
    counterparty: result.payer
      ? { account: result.payer, ...(context.team ? { team: context.team } : {}) }
      : undefined,
    purpose: context.purpose,
    scanId: context.scanId,
    ts: context.ts ?? new Date().toISOString(),
  };
}

/**
 * Writes a revenue line for every successful settle. `describe` names the purchase from the
 * settled requirements (e.g. the package bought). `teamOf` tags payments from our own accounts,
 * read live from the registry topic; a lookup that throws tags the line `unverified`. Write
 * errors are reported, never swallowed.
 */
export function recordRevenue(
  server: x402ResourceServer,
  describe: (payment: SettledPayment) => RevenueContext,
  write: (entry: LedgerEntry) => Promise<unknown>,
  onError: (error: unknown) => void = (error) => console.error("ledger write failed", error),
  teamOf?: TeamOf,
): x402ResourceServer {
  return server.onAfterSettle(async (ctx) => {
    const payment = ctx as unknown as SettledPayment;
    const context = describe(payment);
    const team = teamOf
      ? await teamOf(payment.result.payer).catch(() => "unverified")
      : context.team;
    const entry = settlementToLedger(payment, { ...context, ...(team ? { team } : {}) });
    if (entry) await write(entry).catch(onError);
  });
}
