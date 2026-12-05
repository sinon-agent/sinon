import { dnsEncodeName } from "@ensdomains/ensjs/utils/v2";
import {
  type Address,
  concat,
  encodeAbiParameters,
  encodeFunctionData,
  type Hex,
  namehash,
  numberToHex,
  type PrivateKeyAccount,
  recoverTypedDataAddress,
  size,
} from "viem";

/** ERC-7930 interoperable address (v1, eip155 chain type). Empty `address` = the chain's native asset. */
export function erc7930(chainId: number, address?: Address): Hex {
  const ref = numberToHex(chainId);
  const refBytes = ref.length % 2 ? `0x0${ref.slice(2)}` : ref;
  const addr: Hex = address ? (address.toLowerCase() as Hex) : "0x";
  return concat([
    "0x0001", // version
    "0x0000", // chain type: eip155
    numberToHex(size(refBytes as Hex), { size: 1 }),
    refBytes as Hex,
    numberToHex(size(addr), { size: 1 }),
    addr,
  ]);
}

/** ENSIP-25 text key linking the name to its ERC-8004 entry. */
export function agentRegistrationKey(chainId: number, registry: Address, agentId: bigint): string {
  return `agent-registration[${erc7930(chainId, registry)}][${agentId}]`;
}

/** ENSIP-31 value: entries concatenated, earliest preferred per asset. */
export function paymentPreference(entries: { chainId: number; asset?: Address }[]): Hex {
  return concat(entries.map((e) => erc7930(e.chainId, e.asset)));
}

/** ENSIP-28 listing: `abi.encode(address...)`. */
export function encodeAccounts(accounts: Address[]): Hex {
  return encodeAbiParameters(
    accounts.map(() => ({ type: "address" })),
    accounts,
  );
}

const CONSENT_TYPES = {
  Consent: [
    { name: "node", type: "bytes32" },
    { name: "accountChainId", type: "uint256" },
    { name: "account", type: "address" },
    { name: "expiresAt", type: "uint256" },
  ],
} as const;

function consentTypedData(
  name: string,
  recordsChainId: number,
  accountChainId: number,
  account: Address,
  expiresAt: bigint,
) {
  return {
    domain: { name: "ENS Name Owned Accounts", version: "1", chainId: recordsChainId },
    types: CONSENT_TYPES,
    primaryType: "Consent" as const,
    message: { node: namehash(name), accountChainId: BigInt(accountChainId), account, expiresAt },
  };
}

export interface AccountProof {
  key: string;
  value: Hex;
}

/** ENSIP-28 proof record signed by the listed account itself (EIP-712 consent). */
export async function signAccountProof(
  signer: PrivateKeyAccount,
  {
    name,
    recordsChainId,
    accountChainId,
    expiresAt,
  }: { name: string; recordsChainId: number; accountChainId: number; expiresAt: bigint },
): Promise<AccountProof> {
  const signature = await signer.signTypedData(
    consentTypedData(name, recordsChainId, accountChainId, signer.address, expiresAt),
  );
  return {
    key: `accounts[${accountChainId}][${signer.address.toLowerCase()}]`,
    value: encodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], [expiresAt, signature]),
  };
}

/** Verifies a proof for an EOA (ecrecover path of ENSIP-28). */
export async function verifyAccountProof(
  {
    name,
    recordsChainId,
    accountChainId,
    account,
  }: { name: string; recordsChainId: number; accountChainId: number; account: Address },
  expiresAt: bigint,
  signature: Hex,
  now = BigInt(Math.floor(Date.now() / 1000)),
): Promise<boolean> {
  if (
    expiresAt === 0n ||
    signature === "0x" ||
    now >= expiresAt ||
    expiresAt - now > 2n * 365n * 86_400n
  ) {
    return false;
  }
  const recovered = await recoverTypedDataAddress({
    ...consentTypedData(name, recordsChainId, accountChainId, account, expiresAt),
    signature,
  });
  return recovered.toLowerCase() === account.toLowerCase();
}

const RESOLVER_WRITE_ABI = [
  {
    name: "setText",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "name", type: "bytes" },
      { name: "key", type: "string" },
      { name: "value", type: "string" },
    ],
    outputs: [],
  },
  {
    name: "setData",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "name", type: "bytes" },
      { name: "key", type: "string" },
      { name: "value", type: "bytes" },
    ],
    outputs: [],
  },
] as const;

/** Encoded resolver calls for one name, ready for `multicall`. */
export function recordCalls(
  name: string,
  { texts = {}, data = {} }: { texts?: Record<string, string>; data?: Record<string, Hex> },
): Hex[] {
  const dnsName = dnsEncodeName(name);
  return [
    ...Object.entries(texts).map(([key, value]) =>
      encodeFunctionData({
        abi: RESOLVER_WRITE_ABI,
        functionName: "setText",
        args: [dnsName, key, value],
      }),
    ),
    ...Object.entries(data).map(([key, value]) =>
      encodeFunctionData({
        abi: RESOLVER_WRITE_ABI,
        functionName: "setData",
        args: [dnsName, key, value],
      }),
    ),
  ];
}
