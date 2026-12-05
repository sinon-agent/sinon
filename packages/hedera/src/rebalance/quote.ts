import { type Address, createPublicClient, http, pad } from "viem";
import { ROUTE } from "./constants.ts";

const POOL_ABI = [
  {
    name: "slot0",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "sqrtPriceX96", type: "uint160" },
      { name: "tick", type: "int24" },
      { name: "observationIndex", type: "uint16" },
      { name: "observationCardinality", type: "uint16" },
      { name: "observationCardinalityNext", type: "uint16" },
      { name: "feeProtocol", type: "uint8" },
      { name: "unlocked", type: "bool" },
    ],
  },
  {
    name: "token0",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "address" }],
  },
  {
    name: "fee",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint24" }],
  },
] as const;

const OFT_ABI = [
  {
    name: "quoteSend",
    type: "function",
    stateMutability: "view",
    inputs: [
      {
        name: "sendParam",
        type: "tuple",
        components: [
          { name: "dstEid", type: "uint32" },
          { name: "to", type: "bytes32" },
          { name: "amountLD", type: "uint256" },
          { name: "minAmountLD", type: "uint256" },
          { name: "extraOptions", type: "bytes" },
          { name: "composeMsg", type: "bytes" },
          { name: "oftCmd", type: "bytes" },
        ],
      },
      { name: "payInLzToken", type: "bool" },
    ],
    outputs: [
      {
        name: "fee",
        type: "tuple",
        components: [
          { name: "nativeFee", type: "uint256" },
          { name: "lzTokenFee", type: "uint256" },
        ],
      },
    ],
  },
] as const;

const Q96 = 2n ** 96n;

/** USDC -> USDT0 out from the pool's spot price and fee. Both tokens have 6 decimals. */
export function swapOutFromSpot(
  amountIn: bigint,
  sqrtPriceX96: bigint,
  feePips: number,
  usdcIsToken0: boolean,
): bigint {
  const afterFee = (amountIn * BigInt(1_000_000 - feePips)) / 1_000_000n;
  const priceNum = sqrtPriceX96 * sqrtPriceX96; // token1 per token0, scaled by Q96^2
  return usdcIsToken0 ? (afterFee * priceNum) / (Q96 * Q96) : (afterFee * Q96 * Q96) / priceNum;
}

export interface RebalanceQuote {
  amountIn: bigint;
  swapOut: bigint;
  lzFeeTinybar: bigint;
  acrossOut: bigint;
  hbarUsd: number;
  /** Total cost in USD: (in - out) + LayerZero fee; Hedera and Arbitrum gas are not included. */
  costUsd: number;
  feePct: number;
  expectedFillSeconds: number;
}

export interface QuoteDeps {
  fetch?: typeof fetch;
  readPool?: () => Promise<{ sqrtPriceX96: bigint; fee: number; usdcIsToken0: boolean }>;
  readLzFee?: (amount: bigint, to: Address) => Promise<bigint>;
}

/** Read-only quote for one rebalance of `amountIn` USDC (6 decimals) to `recipient` on Base. */
export async function quoteRebalance(
  amountIn: bigint,
  recipient: Address,
  deps: QuoteDeps = {},
): Promise<RebalanceQuote> {
  const doFetch = deps.fetch ?? fetch;
  const hedera = createPublicClient({ transport: http(ROUTE.hederaRpc) });

  const pool =
    (await deps.readPool?.()) ??
    (await (async () => {
      const [slot0, token0, fee] = await Promise.all([
        hedera.readContract({ address: ROUTE.saucerPool, abi: POOL_ABI, functionName: "slot0" }),
        hedera.readContract({ address: ROUTE.saucerPool, abi: POOL_ABI, functionName: "token0" }),
        hedera.readContract({ address: ROUTE.saucerPool, abi: POOL_ABI, functionName: "fee" }),
      ]);
      return {
        sqrtPriceX96: slot0[0],
        fee,
        usdcIsToken0: token0.toLowerCase() === ROUTE.usdcHedera,
      };
    })());
  const swapOut = swapOutFromSpot(amountIn, pool.sqrtPriceX96, pool.fee, pool.usdcIsToken0);

  const lzFeeTinybar =
    (await deps.readLzFee?.(swapOut, recipient)) ??
    (
      await hedera.readContract({
        address: ROUTE.usdt0Oft,
        abi: OFT_ABI,
        functionName: "quoteSend",
        args: [
          {
            dstEid: ROUTE.arbitrumEid,
            to: pad(recipient),
            amountLD: swapOut,
            minAmountLD: (swapOut * 99n) / 100n,
            extraOptions: "0x",
            composeMsg: "0x",
            oftCmd: "0x",
          },
          false,
        ],
      })
    ).nativeFee;

  const rateRes = await doFetch(`${ROUTE.hederaMirror}/api/v1/network/exchangerate`);
  const rate = (
    (await rateRes.json()) as { current_rate: { cent_equivalent: number; hbar_equivalent: number } }
  ).current_rate;
  const hbarUsd = rate.cent_equivalent / rate.hbar_equivalent / 100;

  const params = new URLSearchParams({
    tradeType: "exactInput",
    amount: swapOut.toString(),
    inputToken: ROUTE.usdt0Arbitrum,
    originChainId: "42161",
    outputToken: ROUTE.usdcBase,
    destinationChainId: "8453",
    depositor: recipient,
  });
  const across = (await (await doFetch(`${ROUTE.acrossApi}/swap/approval?${params}`)).json()) as {
    expectedOutputAmount?: string;
    expectedFillTime?: number;
    message?: string;
  };
  if (!across.expectedOutputAmount)
    throw new Error(`Across quote failed: ${across.message ?? "no amount"}`);
  const acrossOut = BigInt(across.expectedOutputAmount);

  const lzUsd = (Number(lzFeeTinybar) / 1e8) * hbarUsd;
  const costUsd = Number(amountIn - acrossOut) / 1e6 + lzUsd;
  return {
    amountIn,
    swapOut,
    lzFeeTinybar,
    acrossOut,
    hbarUsd,
    costUsd,
    feePct: costUsd / (Number(amountIn) / 1e6),
    expectedFillSeconds: (across.expectedFillTime ?? 0) + 180,
  };
}
