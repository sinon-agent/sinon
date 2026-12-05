import { AccountCreateTransaction, type Client, Hbar, PrivateKey } from "@hiero-ledger/sdk";

export interface CreatedAccount {
  accountId: string;
  evmAddress: string;
  /** Raw hex ECDSA key. Store it only in a gitignored env file. */
  privateKey: string;
}

/**
 * Creates an ECDSA account with an EVM alias (so its address is not the long-zero form and
 * ecrecover works), funded by the operator, with unlimited automatic token associations.
 */
export async function createAliasedAccount(
  client: Client,
  initialHbar: number,
): Promise<CreatedAccount> {
  const key = PrivateKey.generateECDSA();
  const response = await new AccountCreateTransaction()
    .setECDSAKeyWithAlias(key)
    .setInitialBalance(new Hbar(initialHbar))
    .setMaxAutomaticTokenAssociations(-1)
    .execute(client);
  const receipt = await response.getReceipt(client);
  if (!receipt.accountId) throw new Error(`account create failed: ${receipt.status.toString()}`);
  return {
    accountId: receipt.accountId.toString(),
    evmAddress: `0x${key.publicKey.toEvmAddress()}`,
    privateKey: `0x${key.toStringRaw()}`,
  };
}
