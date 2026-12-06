import {
  AccountId,
  type Client,
  Hbar,
  HbarUnit,
  TokenId,
  TransferTransaction,
} from "@hiero-ledger/sdk";
import { HBAR_ASSET, toMirrorTxId } from "./transactions.ts";

export interface TransferInput {
  /** Debited account; must be the client's operator. */
  from: string;
  to: string;
  /** Token id, or `0.0.0` for HBAR (amount in tinybars). */
  asset: string;
  /** Atomic units, decimal string. */
  amount: string;
  memo?: string;
}

/**
 * Sends one transfer from the operator and waits for its receipt. Returns the Mirror Node form of
 * the transaction id. A non-SUCCESS receipt throws. The receipt is only a first check: callers that
 * claim the transfer happened read it back from the Mirror Node.
 */
export async function transferAsset(client: Client, input: TransferInput): Promise<string> {
  const amount = BigInt(input.amount);
  if (amount <= 0n) throw new Error("transfer amount must be positive");
  const from = AccountId.fromString(input.from);
  const to = AccountId.fromString(input.to);
  const tx = new TransferTransaction();
  if (input.asset === HBAR_ASSET) {
    tx.addHbarTransfer(from, Hbar.from((-amount).toString(), HbarUnit.Tinybar));
    tx.addHbarTransfer(to, Hbar.from(amount.toString(), HbarUnit.Tinybar));
  } else {
    const token = TokenId.fromString(input.asset);
    tx.addTokenTransfer(token, from, -amount);
    tx.addTokenTransfer(token, to, amount);
  }
  if (input.memo) tx.setTransactionMemo(input.memo.slice(0, 100));
  const response = await tx.execute(client);
  const receipt = await response.getReceipt(client);
  if (receipt.status.toString() !== "SUCCESS") {
    throw new Error(`transfer failed: ${receipt.status.toString()}`);
  }
  return toMirrorTxId(response.transactionId.toString());
}
