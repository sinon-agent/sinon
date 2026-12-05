import { setTextParameters } from "@ensdomains/ensjs/utils/v2";
import type { Account, Address, Chain, Hash, PublicClient, Transport, WalletClient } from "viem";
import { encodeFunctionData } from "viem";
import { type Verdict, verdictToTexts } from "./verdict.ts";

const MULTICALL_ABI = [
  {
    name: "multicall",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "calls", type: "bytes[]" }],
    outputs: [{ name: "", type: "bytes[]" }],
  },
] as const;

/**
 * Writes every verdict record in one multicall on the verdict resolver. The signer only needs
 * setter roles for the `sinon:*` text keys (Calchas), not ownership of the name.
 */
export async function writeVerdict(
  wallet: WalletClient<Transport, Chain, Account>,
  publicClient: PublicClient,
  { resolver, name, verdict }: { resolver: Address; name: string; verdict: Verdict },
): Promise<Hash> {
  const calls = verdictToTexts(verdict).map(({ key, value }) => {
    const p = setTextParameters({ name, key, value });
    return encodeFunctionData(p as Parameters<typeof encodeFunctionData>[0]);
  });
  const hash = await wallet.writeContract({
    address: resolver,
    abi: MULTICALL_ABI,
    functionName: "multicall",
    args: [calls],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`verdict write reverted: ${hash}`);
  return hash;
}
