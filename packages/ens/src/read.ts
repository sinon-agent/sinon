import { type Chain, createPublicClient, http, type PublicClient, type Transport } from "viem";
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
