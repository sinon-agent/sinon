import { registryRoles } from "@ensdomains/ensjs/utils/v2";
import {
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
  zeroAddress,
} from "viem";

export const USER_REGISTRY_ABI = [
  {
    name: "register",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "label", type: "string" },
      { name: "owner", type: "address" },
      { name: "registry", type: "address" },
      { name: "resolver", type: "address" },
      { name: "roleBitmap", type: "uint256" },
      { name: "expiry", type: "uint64" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    name: "getResolver",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "label", type: "string" }],
    outputs: [{ type: "address" }],
  },
  {
    name: "grantRootRoles",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "roleBitmap", type: "uint256" },
      { name: "account", type: "address" },
    ],
    outputs: [{ type: "bool" }],
  },
  {
    name: "hasRootRoles",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "roleBitmap", type: "uint256" },
      { name: "account", type: "address" },
    ],
    outputs: [{ type: "bool" }],
  },
] as const;

export const MULTICALL_ABI = [
  {
    name: "multicall",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "calls", type: "bytes[]" }],
    outputs: [{ type: "bytes[]" }],
  },
] as const;

const r = registryRoles;
/** Roles the name owner keeps on every subname. */
export const SUBNAME_OWNER_ROLES =
  r.ROLE_SET_RESOLVER |
  r.ROLE_SET_RESOLVER_ADMIN |
  r.ROLE_SET_SUBREGISTRY |
  r.ROLE_SET_SUBREGISTRY_ADMIN |
  r.ROLE_RENEW |
  r.ROLE_RENEW_ADMIN |
  r.ROLE_UNREGISTER |
  r.ROLE_UNREGISTER_ADMIN;

export async function subnameExists(
  pub: PublicClient,
  registry: Address,
  label: string,
): Promise<boolean> {
  const resolver = await pub.readContract({
    address: registry,
    abi: USER_REGISTRY_ABI,
    functionName: "getResolver",
    args: [label],
  });
  return resolver !== zeroAddress;
}

/** Registers `<label>` under the registry, owned by `owner`, resolving through `resolver`. */
export async function createSubname(
  wallet: WalletClient<Transport, Chain, Account>,
  pub: PublicClient,
  {
    registry,
    label,
    owner,
    resolver,
    days = 300,
  }: { registry: Address; label: string; owner: Address; resolver: Address; days?: number },
): Promise<Hex> {
  const expiry = BigInt(Math.floor(Date.now() / 1000) + days * 86_400);
  const hash = await wallet.writeContract({
    address: registry,
    abi: USER_REGISTRY_ABI,
    functionName: "register",
    args: [label, owner, zeroAddress, resolver, SUBNAME_OWNER_ROLES, expiry],
  });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`subname ${label} reverted: ${hash}`);
  return hash;
}

export async function multicall(
  wallet: WalletClient<Transport, Chain, Account>,
  pub: PublicClient,
  resolver: Address,
  calls: Hex[],
): Promise<Hex> {
  const hash = await wallet.writeContract({
    address: resolver,
    abi: MULTICALL_ABI,
    functionName: "multicall",
    args: [calls],
  });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`multicall reverted: ${hash}`);
  return hash;
}
