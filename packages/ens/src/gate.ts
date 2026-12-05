import {
  type Account,
  type Address,
  type Chain,
  defineChain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
} from "viem";
import type { Verdict } from "./verdict.ts";

/**
 * The Verdict Gate on Hedera (#60): Sinon's verdicts readable by Hedera contracts, and a buyer
 * wallet that refuses unverified targets. Addresses from contracts/broadcast/.../296/run-latest.json.
 */
export const HEDERA_GATE = {
  "hedera:testnet": {
    chain: defineChain({
      id: 296,
      name: "Hedera Testnet",
      nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 },
      rpcUrls: { default: { http: ["https://testnet.hashio.io/api"] } },
      blockExplorers: { default: { name: "HashScan", url: "https://hashscan.io/testnet" } },
    }),
    mirror: "https://testnet.mirrornode.hedera.com",
    registry: "0x60044450188a2307D86680715E3D01C75Ccd2909" as Address,
    wallet: "0xC37BD92db24555bBf2e4AF16c6353AcA64f5C9C3" as Address,
  },
} as const;
export type GateNetwork = keyof typeof HEDERA_GATE;

export const VERDICT_REGISTRY_ABI = [
  {
    name: "setVerdict",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "target", type: "address" },
      { name: "status", type: "uint8" },
      { name: "lastScan", type: "uint64" },
      { name: "expires", type: "uint64" },
      { name: "reportHash", type: "bytes32" },
      { name: "findings", type: "string" },
    ],
    outputs: [],
  },
  {
    name: "verdictOf",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "target", type: "address" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "status", type: "uint8" },
          { name: "lastScan", type: "uint64" },
          { name: "expires", type: "uint64" },
          { name: "reportHash", type: "bytes32" },
          { name: "findings", type: "string" },
        ],
      },
    ],
  },
  {
    name: "isSafe",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "target", type: "address" }],
    outputs: [{ type: "bool" }],
  },
] as const;

export type GateStatus = "none" | "pass" | "fail" | "inconclusive";
const ON_CHAIN: Record<Exclude<GateStatus, "none">, number> = { pass: 1, fail: 2, inconclusive: 3 };
const FROM_CHAIN: GateStatus[] = ["none", "pass", "fail", "inconclusive"];

/** The ENS verdict status as the registry's enum. `expired` is never written: expiry is on-chain. */
export function gateStatusCode(status: Verdict["status"]): number {
  if (status === "expired") throw new Error("expired is derived from `expires`, never written");
  return ON_CHAIN[status];
}

export interface HederaVerdict {
  status: GateStatus;
  lastScan: number;
  expires: number;
  reportHash: Hex;
  findings: string;
  isSafe: boolean;
}

/** Long-zero EVM address of an account id (`0.0.1234` -> 0x0000…04d2). */
export function longZeroAddress(accountId: string): Address {
  const m = /^0\.0\.(\d+)$/.exec(accountId);
  if (!m) throw new Error(`not an account id: ${accountId}`);
  return `0x${BigInt(m[1] as string)
    .toString(16)
    .padStart(40, "0")}` as Address;
}

/**
 * The EVM address a Hedera account pays from: its alias if it has one, else the long-zero form.
 * Accepts an EVM address unchanged.
 */
export async function evmAddressOf(
  account: string,
  mirror: string,
  doFetch: typeof fetch = fetch,
): Promise<Address> {
  if (/^0x[0-9a-fA-F]{40}$/.test(account)) return account.toLowerCase() as Address;
  const res = await doFetch(`${mirror}/api/v1/accounts/${account}`);
  if (!res.ok) throw new Error(`mirror node ${res.status} for ${account}`);
  const body = (await res.json()) as { evm_address?: string | null };
  return (body.evm_address?.toLowerCase() as Address | undefined) ?? longZeroAddress(account);
}

/** Reads a target's verdict on the Hedera registry, live. */
export async function readHederaVerdict(
  client: PublicClient,
  registry: Address,
  target: Address,
): Promise<HederaVerdict> {
  const [v, isSafe] = await Promise.all([
    client.readContract({
      address: registry,
      abi: VERDICT_REGISTRY_ABI,
      functionName: "verdictOf",
      args: [target],
    }),
    client.readContract({
      address: registry,
      abi: VERDICT_REGISTRY_ABI,
      functionName: "isSafe",
      args: [target],
    }),
  ]);
  return {
    status: FROM_CHAIN[v.status] ?? "none",
    lastScan: Number(v.lastScan),
    expires: Number(v.expires),
    reportHash: v.reportHash,
    findings: v.findings,
    isSafe,
  };
}

/** Writes a verdict to the Hedera registry. The signer must hold VERDICT_WRITER_ROLE (Calchas). */
export async function writeHederaVerdict(
  wallet: WalletClient<Transport, Chain, Account>,
  client: PublicClient,
  { registry, target, verdict }: { registry: Address; target: Address; verdict: Verdict },
): Promise<Hex> {
  const hash = await wallet.writeContract({
    address: registry,
    abi: VERDICT_REGISTRY_ABI,
    functionName: "setVerdict",
    args: [
      target,
      gateStatusCode(verdict.status),
      BigInt(Math.floor(Date.parse(verdict.lastScan) / 1000)),
      BigInt(Math.floor(Date.parse(verdict.expires) / 1000)),
      verdict.reportHash as Hex,
      verdict.findings,
    ],
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`hedera verdict reverted: ${hash}`);
  return hash;
}
