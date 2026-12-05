// Before the wallet signs a scan payment, the recipient the backend asks for must be an account Sinon
// itself lists on ENS: `sinonai.eth`'s `accounts[<chainId>]` (ENSIP-28). A misconfigured or
// tampered backend then cannot redirect the owner's money, and the check is ENS doing real work.

import { evmAddressOf } from "@sinon/ens";
import type { Address } from "viem";
import { PARENT, readSinonAccounts } from "./ens";

const CHAIN: Record<string, number> = { "hedera:testnet": 296, "hedera:mainnet": 295 };
const MIRROR: Record<string, string> = {
  "hedera:testnet": "https://testnet.mirrornode.hedera.com",
  "hedera:mainnet": "https://mainnet-public.mirrornode.hedera.com",
};

export interface Payee {
  account: string;
  address: Address;
  record: string;
}

export class PayeeRefused extends Error {}

/** Resolves `payTo` to its paying address and requires it in Sinon's ENS account list. */
export async function checkPayee(network: string, payTo: string): Promise<Payee> {
  const chainId = CHAIN[network];
  const mirror = MIRROR[network];
  if (!chainId || !mirror) throw new PayeeRefused(`Payments on ${network} are not supported here.`);
  const record = `accounts[${chainId}]`;
  const [listed, address] = await Promise.all([
    readSinonAccounts(chainId).catch(() => null),
    evmAddressOf(payTo, mirror).catch(() => null),
  ]);
  if (!listed)
    throw new PayeeRefused(
      `Could not read ${PARENT}'s ${record} record, so the recipient cannot be checked. Nothing was signed. Try again.`,
    );
  if (!address)
    throw new PayeeRefused(
      `Could not resolve the recipient ${payTo} on the Mirror Node. Nothing was signed. Try again.`,
    );
  if (!listed.includes(address.toLowerCase() as Address))
    throw new PayeeRefused(
      `Refused: the backend asked you to pay ${payTo}, which is not an account Sinon lists in ${PARENT} (${record}). Nothing was signed. Tell the Sinon team.`,
    );
  return { account: payTo, address, record };
}
