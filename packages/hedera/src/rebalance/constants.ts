import type { Address } from "viem";

/** Hedera mainnet route USDC -> USDT0 -> Arbitrum -> Across -> USDC on Base (checked 3 and 5 Dec 2026). */
export const ROUTE = {
  hederaRpc: "https://mainnet.hashio.io/api",
  hederaMirror: "https://mainnet-public.mirrornode.hedera.com",
  usdcHedera: "0x000000000000000000000000000000000006f89a" as Address, // 0.0.456858
  usdt0Hedera: "0x00000000000000000000000000000000009ce723" as Address, // 0.0.10282787
  saucerPool: "0x00000000000000000000000000000000009ef7dd" as Address, // pool 49, 0.05%
  saucerRouter: "0x00000000000000000000000000000000003c437a" as Address, // SwapRouter 0.0.3949434
  usdt0Oft: "0xe3119e23fC2371d1E6b01775ba312035425A53d6" as Address,
  arbitrumEid: 30110,
  usdt0Arbitrum: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9" as Address,
  usdcBase: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Address,
  acrossApi: "https://app.across.to/api",
} as const;

export const STEPS = ["LOCK", "QUOTE", "SWAP", "SEND", "WAIT", "ACROSS", "DONE"] as const;
export type Step = (typeof STEPS)[number];
