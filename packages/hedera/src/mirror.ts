import type { LedgerEntry } from "@sinon/shared";
import { decodeEntry } from "./ledger.ts";
import { type HederaNetwork, mirrorFetch, mirrorNodeUrl } from "./networks.ts";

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
  fetch: doFetch = mirrorFetch(),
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

export interface ReadLedgerSinceOptions {
  network: HederaNetwork;
  topicId: string;
  /** Only messages with a higher sequence number are returned. 0 reads the whole topic. */
  afterSequence: number;
  fetch?: typeof fetch;
}

/**
 * Reads every ledger message after `afterSequence`, oldest first, across all pages. Meant for
 * running totals: keep the last sequence number and only fetch what is new. Invalid messages are
 * skipped; the returned `lastSequence` still advances past them so they are not re-read.
 */
export async function readLedgerSince({
  network,
  topicId,
  afterSequence,
  fetch: doFetch = mirrorFetch(),
}: ReadLedgerSinceOptions): Promise<{ records: LedgerRecord[]; lastSequence: number }> {
  const base = mirrorNodeUrl(network);
  const records: LedgerRecord[] = [];
  let lastSequence = afterSequence;
  let next: string | null =
    `/api/v1/topics/${topicId}/messages?order=asc&limit=100&sequencenumber=gte:${afterSequence + 1}`; // the Mirror Node rejects gt:0
  while (next) {
    const res = await doFetch(`${base}${next}`);
    if (res.status === 404) break;
    if (!res.ok) throw new Error(`mirror node ${res.status} for topic ${topicId}`);
    const page = (await res.json()) as MirrorPage;
    for (const m of page.messages) {
      lastSequence = Math.max(lastSequence, m.sequence_number);
      const entry = decodeEntry(Buffer.from(m.message, "base64"));
      if (entry)
        records.push({
          sequenceNumber: m.sequence_number,
          consensusTimestamp: m.consensus_timestamp,
          entry,
        });
    }
    next = page.links?.next ?? null;
  }
  return { records, lastSequence };
}
