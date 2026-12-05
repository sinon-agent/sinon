// The Verdict Gate on Hedera: the same verdict, held by SinonVerdictRegistry so a buyer's wallet can
// refuse an unsafe target on-chain. Read-only, live, no wallet.

import { evmAddressOf, HEDERA_GATE, type HederaVerdict, readHederaVerdict } from "@sinon/ens";
import { type Address, createPublicClient, http, type PublicClient } from "viem";
import { HEDERA_NET, isHederaId } from "./ens";

const gate = HEDERA_GATE[`hedera:${HEDERA_NET}` as keyof typeof HEDERA_GATE] ?? null;

/** The registry on this network, or null where the gate is not deployed yet. */
export const GATE = gate && {
  registry: gate.registry,
  chainId: gate.chain.id,
  contractUrl: `https://hashscan.io/${HEDERA_NET}/contract/${gate.registry}`,
};

let client: PublicClient | null = null;

export interface GateRead {
  account: string;
  address: Address;
  verdict: HederaVerdict;
  ms: number;
}

/**
 * Reads the gate for the account in a verdict's `sinon:target`. Only Hedera accounts are on the gate:
 * anything else (an endpoint URL) has no gate entry, and the caller shows a dash, never "safe".
 */
export async function readGate(account: string): Promise<GateRead> {
  if (!gate) throw new Error("The gate is not deployed on this network.");
  if (!isHederaId(account)) throw new Error("Not a Hedera account.");
  const t0 = performance.now();
  client ??= createPublicClient({ chain: gate.chain, transport: http() }) as PublicClient;
  const address = await evmAddressOf(account, gate.mirror);
  const verdict = await readHederaVerdict(client, gate.registry, address);
  return { account, address, verdict, ms: Math.round(performance.now() - t0) };
}
