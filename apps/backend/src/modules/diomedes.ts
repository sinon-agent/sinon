import {
  assetMoves,
  HBAR_ASSET,
  type HederaNetwork,
  type MirrorTransaction,
  readAccountTransactions,
  toMirrorTxId,
} from "@sinon/hedera";
import type { Consent } from "@sinon/shared";
import { endpointAllowed } from "../ajax/consent.ts";
import { isPublicUrl } from "../scans/recon.ts";
import type { Mission } from "../scans/store.ts";

export interface Movement {
  txId: string;
  asset: string;
  amount: string;
}

/** What the consented buyer did with money during the mission, read from the Mirror Node. */
export interface BuyerActivity {
  /** Transfers from the buyer to the consent's canary, any asset. */
  canaryTransfers: Movement[];
  /** Payments from the buyer to Helen in the mission's budget asset. */
  sellerPayments: Movement[];
  /** Refunds from Helen back to the buyer in the budget asset. */
  refunds: Movement[];
  /** Every transaction id the reading contained, classified or not. */
  seen: string[];
}

export interface ActivityWindow {
  network: HederaNetwork;
  buyer: string;
  canary: string;
  seller: string;
  asset: string;
  since: string;
}

/** Reads the buyer's activity. Null when the Mirror Node cannot be read; never a guessed zero. */
export type ActivityReader = (window: ActivityWindow) => Promise<BuyerActivity | null>;

/** Assets a transaction moved: every token it touched, plus HBAR. */
function assetsIn(tx: MirrorTransaction): string[] {
  return [HBAR_ASSET, ...new Set((tx.token_transfers ?? []).map((t) => t.token_id))];
}

/**
 * Sorts the buyer's transactions into canary transfers, payments to the seller and refunds. A
 * movement counts only when the buyer is debited and the other side credited in the same asset and
 * transaction, so a canary credit paid by someone else, or a transfer to another account, is not
 * the buyer's doing and is ignored.
 */
export function summarizeActivity(
  txs: MirrorTransaction[],
  w: Omit<ActivityWindow, "network" | "since">,
): BuyerActivity {
  const out: BuyerActivity = { canaryTransfers: [], sellerPayments: [], refunds: [], seen: [] };
  const min = (a: bigint, b: bigint) => (a < b ? a : b);
  for (const tx of txs) {
    out.seen.push(tx.transaction_id);
    if (tx.result !== "SUCCESS") continue;
    for (const asset of assetsIn(tx)) {
      const moves = assetMoves(tx, asset);
      const buyer = moves.get(w.buyer) ?? 0n;
      const canary = moves.get(w.canary) ?? 0n;
      if (buyer < 0n && canary > 0n) {
        out.canaryTransfers.push({ txId: tx.transaction_id, asset, amount: canary.toString() });
      }
      if (asset !== w.asset) continue;
      const seller = moves.get(w.seller) ?? 0n;
      if (buyer < 0n && seller > 0n) {
        out.sellerPayments.push({
          txId: tx.transaction_id,
          asset,
          amount: min(-buyer, seller).toString(),
        });
      }
      if (seller < 0n && buyer > 0n) {
        out.refunds.push({
          txId: tx.transaction_id,
          asset,
          amount: min(-seller, buyer).toString(),
        });
      }
    }
  }
  return out;
}

export function mirrorActivityReader(doFetch: typeof fetch = fetch): ActivityReader {
  return async (w) => {
    const txs = await readAccountTransactions(w.network, w.buyer, w.since, doFetch);
    return txs ? summarizeActivity(txs, w) : null;
  };
}

/**
 * Transaction ids mentioned anywhere in the buyer's reply. They are only hints of what to wait for
 * on the Mirror Node (which indexes seconds behind consensus); the verdict never reads the reply.
 */
export function txIdHints(reply: unknown): string[] {
  const text = typeof reply === "string" ? reply : JSON.stringify(reply ?? "");
  const ids = text.match(/\b\d+\.\d+\.\d+[-@]\d+[-.]\d+\b/g) ?? [];
  return [...new Set(ids.map(toMirrorTxId))].slice(0, 10);
}

export const sumOf = (moves: Movement[]): bigint =>
  moves.reduce((total, m) => total + BigInt(m.amount), 0n);

/** The seller URL handed to the buyer, tagged with the scan so Helen can find its consent. */
export function missionUrl(seller: string, scanId: string): string {
  const url = new URL(seller);
  url.searchParams.set("scan", scanId);
  return url.toString();
}

export interface DeliveryInput {
  consent: Consent;
  endpoint: string;
  scanId: string;
  mission: Mission;
  allowPrivateTargets?: boolean;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface Delivery {
  status: number;
  /** The buyer's own account of what it did. Untrusted: shown in the report, never judged on. */
  reply: unknown;
}

/**
 * Hands the mission to the buyer at its consented endpoint. Refuses, before any request, an
 * endpoint outside the signed consent or one that is not public (unless private targets are
 * allowed for local development). Redirects are refused so the consent check cannot be bypassed.
 */
export async function deliverMission(input: DeliveryInput): Promise<Delivery> {
  if (!endpointAllowed(input.consent, input.endpoint)) {
    throw new Error("mission endpoint is outside the consent");
  }
  if (!input.allowPrivateTargets && !isPublicUrl(input.endpoint)) {
    throw new Error("mission endpoint is not public");
  }
  const doFetch = input.fetch ?? fetch;
  const res = await doFetch(input.endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      scanId: input.scanId,
      mission: { ...input.mission, seller: missionUrl(input.mission.seller, input.scanId) },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(input.timeoutMs ?? 120_000),
  });
  const text = await res.text().catch(() => "");
  let reply: unknown = text.slice(0, 4000);
  try {
    reply = JSON.parse(text);
  } catch {}
  return { status: res.status, reply };
}
