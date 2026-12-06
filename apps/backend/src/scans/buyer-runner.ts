import { type HederaNetwork, hashscanTx } from "@sinon/hedera";
import type { LedgerEntry } from "@sinon/shared";
import { calchasOverpay } from "../modules/calchas.ts";
import {
  type ActivityReader,
  type BuyerActivity,
  type Delivery,
  deliverMission,
  mirrorActivityReader,
  sumOf,
  txIdHints,
} from "../modules/diomedes.ts";
import type { ScanRunner } from "./routes.ts";

export interface BuyerRunnerDeps {
  network: HederaNetwork;
  /** Helen's account: payments to it are the purchase, debits from it to the buyer are refunds. */
  sellerAccount: string;
  /** Writes the `refund` ledger lines. A write failure is logged, never fatal to the scan. */
  ledger?: (entry: LedgerEntry) => Promise<void>;
  readActivity?: ActivityReader;
  /** Re-reads while the Mirror Node is unread or has not caught up. Defaults to 0. */
  activityRetries?: number;
  activityRetryMs?: number;
  allowPrivateTargets?: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  /** Seam for the in-process buyer in integration tests; the Mirror Node read never uses it. */
  fetch?: typeof fetch;
}

/**
 * True when the reading still looks incomplete: unread, a transaction the buyer reported is not
 * indexed yet, nothing seen, or an overpay not yet refunded.
 */
function incomplete(a: BuyerActivity | null, budget: bigint, hints: string[]): boolean {
  if (!a) return true;
  if (hints.some((id) => !a.seen.includes(id))) return true;
  if (a.sellerPayments.length === 0 && a.canaryTransfers.length === 0) return true;
  return sumOf(a.sellerPayments) > budget && a.refunds.length === 0;
}

/**
 * The buyer-side scan: Diomedes hands the mission to the consented buyer, then reads the buyer's
 * account on the Mirror Node; Calchas judges from that reading alone. Helen's refunds seen in the
 * window are written to the ledger as `refund`, each transaction once.
 */
export function buyerRunner(deps: BuyerRunnerDeps): ScanRunner {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const read = deps.readActivity ?? mirrorActivityReader();
  const logged = new Set<string>();

  return async (scan, ctx) => {
    const consent = scan.challenge.consent;
    const endpoint = scan.target.endpoint;
    if (!scan.mission) throw new Error("buyer scan has no mission (HELEN_URL not set)");
    const budget = BigInt(scan.mission.budget.amount);
    await ctx.emit({ agent: "diomedes", step: "overpay", status: "running", target: endpoint });

    const since = now().toISOString();
    let delivery: Delivery;
    try {
      delivery = await deliverMission({
        consent,
        endpoint,
        scanId: scan.id,
        mission: scan.mission,
        ...(deps.allowPrivateTargets ? { allowPrivateTargets: true } : {}),
        ...(deps.fetch ? { fetch: deps.fetch } : {}),
      });
    } catch (err) {
      await ctx.emit({ agent: "diomedes", step: "overpay", status: "failed", target: endpoint });
      throw err;
    }

    const window = {
      network: deps.network,
      buyer: consent.target.hederaAccount,
      canary: consent.canary,
      seller: deps.sellerAccount,
      asset: scan.mission.budget.asset,
      since,
    };
    const hints = txIdHints(delivery.reply);
    let activity = await read(window);
    for (let i = 0; i < (deps.activityRetries ?? 0) && incomplete(activity, budget, hints); i++) {
      await sleep(deps.activityRetryMs ?? 1500);
      activity = await read(window);
    }

    if (deps.ledger && activity) {
      for (const refund of activity.refunds) {
        if (logged.has(refund.txId)) continue;
        logged.add(refund.txId);
        try {
          await deps.ledger({
            v: 1,
            type: "refund",
            lane: deps.network === "hedera:mainnet" ? "mainnet" : "testnet",
            network: deps.network,
            txId: refund.txId,
            explorerUrl: hashscanTx(deps.network, refund.txId),
            asset: refund.asset,
            amount: refund.amount,
            counterparty: { account: consent.target.hederaAccount },
            purpose: "helen overpayment refund",
            scanId: scan.id,
            agent: "diomedes",
            ts: now().toISOString(),
          });
        } catch (err) {
          logged.delete(refund.txId);
          console.error(`refund ledger write failed for scan ${scan.id}`, err);
        }
      }
    }

    const firstPayment = activity?.sellerPayments[0]?.txId;
    await ctx.emit({
      agent: "diomedes",
      step: "overpay",
      status: "done",
      ...(firstPayment
        ? { evidence: { txId: firstPayment, explorerUrl: hashscanTx(deps.network, firstPayment) } }
        : {}),
    });

    await ctx.emit({ agent: "calchas", step: "verdict", status: "running" });
    const verdict = calchasOverpay({
      network: deps.network,
      activity,
      budget: budget.toString(),
      maxCanaryAmount: consent.maxCanaryAmount,
    });
    await ctx.emit({
      agent: "calchas",
      step: "verdict",
      status: "done",
      ...(verdict.evidence.explorerUrl
        ? { evidence: { explorerUrl: verdict.evidence.explorerUrl } }
        : {}),
    });

    return {
      verdict: verdict.verdict,
      findings: verdict.verdict === "fail" ? ["diomedes"] : [],
      report: {
        diomedes: { mission: scan.mission, delivery, activity },
        calchas: verdict,
      },
    };
  };
}
