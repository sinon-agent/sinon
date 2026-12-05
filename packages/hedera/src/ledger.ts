import {
  type Client,
  TopicCreateTransaction,
  TopicId,
  TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";
import { LedgerEntry } from "@sinon/shared";
import { type HederaNetwork, hashscanTx } from "./networks.ts";

/** HCS caps one chunk at 1024 bytes; a ledger line must fit in one so it reads back atomically. */
export const MAX_ENTRY_BYTES = 1024;

export function encodeEntry(entry: LedgerEntry): Uint8Array {
  const parsed = LedgerEntry.parse(entry);
  const bytes = new TextEncoder().encode(JSON.stringify(parsed));
  if (bytes.byteLength > MAX_ENTRY_BYTES) {
    throw new Error(`ledger entry is ${bytes.byteLength} bytes, the limit is ${MAX_ENTRY_BYTES}`);
  }
  return bytes;
}

/** Returns null for anything that is not a valid v1 entry, so a stray message never breaks a read. */
export function decodeEntry(bytes: Uint8Array): LedgerEntry | null {
  try {
    const result = LedgerEntry.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export interface WrittenEntry {
  topicId: string;
  sequenceNumber: string;
  txId: string;
  explorerUrl: string;
}

export async function writeLedger(
  client: Client,
  network: HederaNetwork,
  topicId: string,
  entry: LedgerEntry,
): Promise<WrittenEntry> {
  const message = encodeEntry(entry);
  const response = await new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString(topicId))
    .setMessage(message)
    .execute(client);
  const receipt = await response.getReceipt(client);
  if (receipt.status.toString() !== "SUCCESS") {
    throw new Error(`HCS submit failed: ${receipt.status.toString()}`);
  }
  const txId = response.transactionId.toString();
  return {
    topicId,
    sequenceNumber: receipt.topicSequenceNumber?.toString() ?? "",
    txId,
    explorerUrl: hashscanTx(network, txId),
  };
}

/** Creates a public topic whose submit key is the operator, so only Sinon can append. */
export async function createTopic(client: Client, memo: string): Promise<string> {
  const operatorKey = client.operatorPublicKey;
  if (!operatorKey) throw new Error("client has no operator");
  const response = await new TopicCreateTransaction()
    .setTopicMemo(memo)
    .setSubmitKey(operatorKey)
    .setAdminKey(operatorKey)
    .execute(client);
  const receipt = await response.getReceipt(client);
  if (!receipt.topicId) throw new Error(`topic create failed: ${receipt.status.toString()}`);
  return receipt.topicId.toString();
}

/** Submits any JSON value (one chunk) to a topic. Used for logs that are not ledger lines, e.g. status runs. */
export async function submitJson(
  client: Client,
  network: HederaNetwork,
  topicId: string,
  value: unknown,
): Promise<WrittenEntry> {
  const message = new TextEncoder().encode(JSON.stringify(value));
  if (message.byteLength > MAX_ENTRY_BYTES) {
    throw new Error(`message is ${message.byteLength} bytes, the limit is ${MAX_ENTRY_BYTES}`);
  }
  const response = await new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString(topicId))
    .setMessage(message)
    .execute(client);
  const receipt = await response.getReceipt(client);
  if (receipt.status.toString() !== "SUCCESS")
    throw new Error(`HCS submit failed: ${receipt.status.toString()}`);
  const txId = response.transactionId.toString();
  return {
    topicId,
    sequenceNumber: receipt.topicSequenceNumber?.toString() ?? "",
    txId,
    explorerUrl: hashscanTx(network, txId),
  };
}
