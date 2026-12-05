import { AccountId, Client, PrivateKey } from "@hiero-ledger/sdk";
import type { HederaNetwork } from "./networks.ts";

export interface HederaSigner {
  network: HederaNetwork;
  accountId: string;
  /** ECDSA secp256k1 key, hex with or without 0x. Sinon's account uses an EVM alias, so never ED25519. */
  privateKey: string;
}

export function createClient({ network, accountId, privateKey }: HederaSigner): Client {
  const client = network === "hedera:mainnet" ? Client.forMainnet() : Client.forTestnet();
  client.setOperator(AccountId.fromString(accountId), PrivateKey.fromStringECDSA(privateKey));
  return client;
}
