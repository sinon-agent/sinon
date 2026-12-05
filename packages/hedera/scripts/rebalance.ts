// pnpm --filter @sinon/hedera rebalance quote <usdc> <recipient-evm>   read-only, no keys, no money
// Executing a rebalance moves real money on mainnet and is not wired yet: it needs the setup
// capital (#8) and Axel's approval of the exact amount before the first run.
import type { Address } from "viem";
import { quoteRebalance } from "../src/rebalance/quote.ts";

const [cmd, usdc, recipient] = process.argv.slice(2);
if (cmd !== "quote" || !usdc || !recipient) {
  throw new Error("usage: rebalance quote <usdc, e.g. 25> <recipient 0x...>");
}
const amountIn = BigInt(Math.round(Number(usdc) * 1e6));
const q = await quoteRebalance(amountIn, recipient as Address);
console.log(
  JSON.stringify(
    {
      in: `${Number(q.amountIn) / 1e6} USDC (Hedera)`,
      afterSwap: `${Number(q.swapOut) / 1e6} USDT0`,
      layerZeroFee: `${Number(q.lzFeeTinybar) / 1e8} HBAR (~$${((Number(q.lzFeeTinybar) / 1e8) * q.hbarUsd).toFixed(3)})`,
      out: `${Number(q.acrossOut) / 1e6} USDC (Base)`,
      costUsd: q.costUsd.toFixed(3),
      feePct: `${(q.feePct * 100).toFixed(2)}%`,
      expectedSeconds: q.expectedFillSeconds,
    },
    null,
    2,
  ),
);
