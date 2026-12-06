import { type HederaNetwork, mirrorFetch, mirrorNodeUrl } from "./networks.ts";

export const HBAR_ASSET = "0.0.0";

export interface MirrorTransfer {
  account: string;
  amount: number;
}

export interface MirrorTokenTransfer {
  token_id: string;
  account: string;
  amount: number;
}

/** The subset of a Mirror Node transaction that payment checks read. */
export interface MirrorTransaction {
  transaction_id: string;
  consensus_timestamp?: string;
  result: string;
  nonce?: number;
  transfers?: MirrorTransfer[];
  token_transfers?: MirrorTokenTransfer[];
}

/**
 * The SDK and facilitators print a transaction id as `0.0.123@1700000000.123456789`; the Mirror
 * Node and HashScan take `0.0.123-1700000000-123456789`. Returns the id unchanged when it is
 * already in the Mirror Node form or not recognised.
 */
export function toMirrorTxId(txId: string): string {
  const m = /^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/.exec(txId.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : txId.trim();
}

/**
 * Net movement of one asset per account in a transaction, as bigints. HBAR reads `transfers`
 * (which include fees); a token reads `token_transfers`.
 */
export function assetMoves(tx: MirrorTransaction, asset: string): Map<string, bigint> {
  const moves = new Map<string, bigint>();
  const rows =
    asset === HBAR_ASSET
      ? (tx.transfers ?? [])
      : (tx.token_transfers ?? []).filter((t) => t.token_id === asset);
  for (const row of rows) {
    moves.set(row.account, (moves.get(row.account) ?? 0n) + BigInt(row.amount));
  }
  return moves;
}

/**
 * Reads one transaction by id. Null when the Mirror Node is unreachable, answers non-2xx or has
 * not indexed it yet; callers treat null as unknown, never as "did not happen".
 */
export async function readTransaction(
  network: HederaNetwork,
  txId: string,
  doFetch: typeof fetch = mirrorFetch(),
): Promise<MirrorTransaction | null> {
  const url = `${mirrorNodeUrl(network)}/api/v1/transactions/${toMirrorTxId(txId)}`;
  let res: Response;
  try {
    res = await doFetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as {
    transactions?: MirrorTransaction[];
  } | null;
  const txs = body?.transactions ?? [];
  return txs.find((t) => (t.nonce ?? 0) === 0) ?? txs[0] ?? null;
}

/**
 * Reads the successful transactions that touched `account` since `since` (ISO), oldest first, up
 * to `limit`. Null when the Mirror Node cannot be read.
 */
export async function readAccountTransactions(
  network: HederaNetwork,
  account: string,
  since: string,
  doFetch: typeof fetch = mirrorFetch(),
  limit = 100,
): Promise<MirrorTransaction[] | null> {
  const seconds = Math.max(0, Math.floor(Date.parse(since) / 1000) - 2);
  const url =
    `${mirrorNodeUrl(network)}/api/v1/transactions?account.id=${account}` +
    `&timestamp=gte:${seconds}&order=asc&limit=${limit}&result=success`;
  let res: Response;
  try {
    res = await doFetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as {
    transactions?: MirrorTransaction[];
  } | null;
  if (!body || !Array.isArray(body.transactions)) return null;
  return body.transactions.filter((t) => t.result === "SUCCESS");
}
