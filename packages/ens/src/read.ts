import { dnsEncodeName } from "@ensdomains/ensjs/utils/v2";
import {
  type Chain,
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  namehash,
  type PublicClient,
  type Transport,
} from "viem";
import { normalize } from "viem/ens";
import { textsToVerdict, VERDICT_KEYS, type Verdict, type VerdictKey } from "./verdict.ts";

export function ensPublicClient(chain: Chain, rpcUrl?: string): PublicClient<Transport, Chain> {
  return createPublicClient({ chain, transport: http(rpcUrl) });
}

/** Reads every verdict record live through the Universal Resolver (no ERC-165 gating). */
export async function readVerdictTexts(
  client: PublicClient,
  name: string,
): Promise<Partial<Record<VerdictKey, string | null>>> {
  const normalized = normalize(name);
  const values = await Promise.all(
    VERDICT_KEYS.map((key) => client.getEnsText({ name: normalized, key }).catch(() => null)),
  );
  return Object.fromEntries(VERDICT_KEYS.map((k, i) => [k, values[i] ?? null]));
}

export async function readVerdict(client: PublicClient, name: string): Promise<Verdict | null> {
  return textsToVerdict(await readVerdictTexts(client, name));
}

const UNIVERSAL_RESOLVER_ABI = [
  {
    name: "resolve",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "name", type: "bytes" },
      { name: "data", type: "bytes" },
    ],
    outputs: [
      { name: "", type: "bytes" },
      { name: "", type: "address" },
    ],
  },
] as const;
const DATA_ABI = [
  {
    name: "data",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "node", type: "bytes32" },
      { name: "key", type: "string" },
    ],
    outputs: [{ name: "", type: "bytes" }],
  },
] as const;

/** Reads an ENSIP-24 data record through the Universal Resolver. Null when absent or empty. */
export async function readEnsData(
  client: PublicClient,
  universalResolver: `0x${string}`,
  name: string,
  key: string,
): Promise<`0x${string}` | null> {
  const normalized = normalize(name);
  const call = encodeFunctionData({
    abi: DATA_ABI,
    functionName: "data",
    args: [namehash(normalized), key],
  });
  try {
    const [result] = await client.readContract({
      address: universalResolver,
      abi: UNIVERSAL_RESOLVER_ABI,
      functionName: "resolve",
      args: [dnsEncodeName(normalized), call],
    });
    const value = decodeFunctionResult({ abi: DATA_ABI, functionName: "data", data: result });
    return value === "0x" ? null : value;
  } catch {
    return null;
  }
}
