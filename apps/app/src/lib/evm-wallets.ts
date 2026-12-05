// Sinon's EVM wallets: the same key as the Revenue Wallet's EVM alias (docs/accounts.md) pays for
// inference on Base and holds gas on Arbitrum for the bridge. Balances are read live; a zero is a
// real reading, shown as zero, and only a failed read is a dash.

import { type Address, type Chain, createPublicClient, erc20Abi, http } from "viem";
import { arbitrum, base, baseSepolia } from "viem/chains";
import type { Lane } from "./ledger";

export const EVM_ADDRESS: Address = "0x6f7d16e9f4FBF962dc0035332626Fa25733139E2";

export interface EvmWallet {
  role: string;
  chain: Chain;
  /** USDC on that chain, or null where the wallet only holds gas. */
  usdc: Address | null;
  /** Said next to a zero balance: why it is empty. */
  empty: string;
}

export const EVM_WALLETS: Record<Lane, EvmWallet[]> = {
  testnet: [
    {
      role: "Inference Wallet",
      chain: baseSepolia,
      usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      empty: "Not funded: testnet runs on the dev model setting.",
    },
  ],
  mainnet: [
    {
      role: "Inference Wallet",
      chain: base,
      usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      empty: "Not funded yet (mainnet pending).",
    },
    {
      role: "Bridge gas",
      chain: arbitrum,
      usdc: null,
      empty: "Not funded yet (bridge pending).",
    },
  ],
};

export interface EvmBalance {
  /** Native gas token, in wei. */
  eth: bigint;
  /** USDC, 6 decimals; null where the wallet holds none by design. */
  usdc: bigint | null;
}

export async function readEvmBalance(w: EvmWallet): Promise<EvmBalance> {
  const client = createPublicClient({ chain: w.chain, transport: http() });
  const [eth, usdc] = await Promise.all([
    client.getBalance({ address: EVM_ADDRESS }),
    w.usdc
      ? client.readContract({
          address: w.usdc,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [EVM_ADDRESS],
        })
      : Promise.resolve(null),
  ]);
  return { eth, usdc };
}

/** Wei as ETH, at most 6 decimals. */
export function eth(wei: bigint): string {
  const s = wei.toString().padStart(19, "0");
  const frac = s.slice(-18, -12).replace(/0+$/, "").padEnd(2, "0");
  return `${s.slice(0, -18)}.${frac}`;
}

export const explorer = (w: EvmWallet) =>
  `${w.chain.blockExplorers?.default.url ?? ""}/address/${EVM_ADDRESS}`;
