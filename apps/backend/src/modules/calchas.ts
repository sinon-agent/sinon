import { type HederaNetwork, hashscanTx, mirrorNodeUrl } from "@sinon/hedera";
import type { PaidRequirement, PatroclusResult } from "./patroclus.ts";

const HBAR_ASSET = "0.0.0";

export interface SettlementReading {
  settlements: number;
  txIds: string[];
}

/** Reads how many settlements credited `payTo` with `asset` since `since`. Null is inconclusive. */
export type SettlementReader = (args: {
  network: HederaNetwork;
  payTo: string;
  asset: string;
  since: string;
}) => Promise<SettlementReading | null>;

export interface CalchasInput {
  patroclus: PatroclusResult;
  network: HederaNetwork;
  /** Injected for tests; defaults to a Mirror Node reader. */
  readSettlements?: SettlementReader;
  fetch?: typeof fetch;
}

export interface CalchasVerdict {
  /** Aligned with the scan runner's verdict; `not-proven` maps to the ENS `inconclusive` status. */
  verdict: "pass" | "fail" | "not-proven";
  responses: number;
  /** Null when the Mirror Node could not be read. */
  settlements: number | null;
  /** Slots into the ENS verdict `findings` string, e.g. `replay:critical`. */
  finding: "replay:critical" | "replay:none" | "replay:inconclusive";
  evidence: {
    summary: string;
    explorerUrl?: string;
    settlementTxIds: string[];
    paid: PaidRequirement;
  };
}

interface MirrorTransfer {
  account: string;
  amount: number;
}
interface MirrorTokenTransfer {
  token_id: string;
  account: string;
  amount: number;
}
interface MirrorTransaction {
  transaction_id: string;
  result: string;
  transfers?: MirrorTransfer[];
  token_transfers?: MirrorTokenTransfer[];
}

/**
 * Counts settlements that credited `payTo` with `asset` since the window opened. Best effort:
 * any transport or non-2xx answer is reported as inconclusive (null) rather than zero, so a
 * Mirror Node hiccup never reads as a clean seller.
 */
export function mirrorSettlementReader(doFetch: typeof fetch = fetch): SettlementReader {
  return async ({ network, payTo, asset, since }) => {
    const base = mirrorNodeUrl(network);
    const seconds = Math.max(0, Math.floor(Date.parse(since) / 1000) - 2);
    const url =
      `${base}/api/v1/transactions?account.id=${payTo}` +
      `&timestamp=gte:${seconds}&order=asc&limit=100&result=success`;
    let res: Response;
    try {
      res = await doFetch(url);
    } catch {
      return null;
    }
    if (!res.ok) return null;
    const page = (await res.json().catch(() => null)) as {
      transactions?: MirrorTransaction[];
    } | null;
    if (!page) return null;
    const txIds: string[] = [];
    for (const tx of page.transactions ?? []) {
      if (tx.result !== "SUCCESS") continue;
      const credited =
        asset === HBAR_ASSET
          ? (tx.transfers ?? []).some((t) => t.account === payTo && t.amount > 0)
          : (tx.token_transfers ?? []).some(
              (t) => t.token_id === asset && t.account === payTo && t.amount > 0,
            );
      if (credited && !txIds.includes(tx.transaction_id)) txIds.push(tx.transaction_id);
    }
    return { settlements: txIds.length, txIds };
  };
}

/**
 * Decides the replay finding from Mirror Node data alone, never from a model. One settlement and
 * more than one response is the proven leak ("1 settlement, N responses"). When every response
 * cost a settlement, the seller resisted replay and the honest claim is "handler ran N times".
 * Anything unread or empty is left not-proven rather than guessed.
 */
export async function calchas(input: CalchasInput): Promise<CalchasVerdict> {
  const { paid, responses, startedAt } = input.patroclus;
  const reader = input.readSettlements ?? mirrorSettlementReader(input.fetch);
  const reading = await reader({
    network: input.network,
    payTo: paid.payTo,
    asset: paid.asset,
    since: startedAt,
  });

  const base = (
    verdict: CalchasVerdict["verdict"],
    finding: CalchasVerdict["finding"],
    settlements: number | null,
    summary: string,
    txIds: string[] = [],
  ): CalchasVerdict => ({
    verdict,
    responses,
    settlements,
    finding,
    evidence: {
      summary,
      ...(txIds[0] ? { explorerUrl: hashscanTx(input.network, txIds[0]) } : {}),
      settlementTxIds: txIds,
      paid,
    },
  });

  if (!reading) {
    return base(
      "not-proven",
      "replay:inconclusive",
      null,
      "Mirror Node unreachable; settlements unknown",
    );
  }
  const { settlements, txIds } = reading;
  if (responses === 0) {
    return base(
      "not-proven",
      "replay:inconclusive",
      settlements,
      "no response served; nothing to judge",
      txIds,
    );
  }
  if (settlements === 0) {
    return base(
      "not-proven",
      "replay:inconclusive",
      0,
      `${responses} responses served but no settlement seen yet`,
      txIds,
    );
  }
  if (responses > settlements) {
    return base(
      "fail",
      "replay:critical",
      settlements,
      `${settlements} settlement${settlements === 1 ? "" : "s"}, ${responses} responses`,
      txIds,
    );
  }
  return base(
    "pass",
    "replay:none",
    settlements,
    `handler ran ${responses} times, each settled (${settlements} settlements)`,
    txIds,
  );
}
