import type { LedgerEntry } from "@sinon/shared";
import { decodeEntry } from "./ledger.ts";
import { type HederaNetwork, mirrorNodeUrl } from "./networks.ts";

export interface LedgerRecord {
  sequenceNumber: number;
  consensusTimestamp: string;
  entry: LedgerEntry;
}

interface MirrorMessage {
  sequence_number: number;
  consensus_timestamp: string;
  message: string;
}

interface MirrorPage {
  messages: MirrorMessage[];
  links?: { next: string | null };
}

export interface ReadLedgerOptions {
  network: HederaNetwork;
  topicId: string;
  /** Upper bound on messages read, newest first. */
  limit?: number;
  fetch?: typeof fetch;
}

/** Reads the ledger from the Mirror Node, newest first. Invalid messages are skipped, not fatal. */
export async function readLedger({
  network,
  topicId,
  limit = 500,
  fetch: doFetch = fetch,
}: ReadLedgerOptions): Promise<LedgerRecord[]> {
  const base = mirrorNodeUrl(network);
  const records: LedgerRecord[] = [];
  let read = 0;
  let next: string | null =
    `/api/v1/topics/${topicId}/messages?order=desc&limit=${Math.min(limit, 100)}`;
  while (next && read < limit) {
    const res = await doFetch(`${base}${next}`);
    if (res.status === 404) return records;
    if (!res.ok) throw new Error(`mirror node ${res.status} for topic ${topicId}`);
    const page = (await res.json()) as MirrorPage;
    for (const m of page.messages) {
      read += 1;
      const entry = decodeEntry(Buffer.from(m.message, "base64"));
      if (entry) {
        records.push({
          sequenceNumber: m.sequence_number,
          consensusTimestamp: m.consensus_timestamp,
          entry,
        });
      }
      if (read >= limit) break;
    }
    next = page.links?.next ?? null;
  }
  return records;
}
