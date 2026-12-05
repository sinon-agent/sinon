import { type GateNetwork, HEDERA_GATE, longZeroAddress } from "@sinon/ens";
import type { HederaNetwork } from "@sinon/hedera";
import { Hono } from "hono";
import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  type Hex,
  http,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { z } from "zod";

/** The guarded wallet's spend entrypoint and the reverts it can raise, for viem to decode. */
export const GUARDED_WALLET_ABI = [
  {
    name: "pay",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  { name: "TargetNotVerified", type: "error", inputs: [{ name: "to", type: "address" }] },
  {
    name: "OverCap",
    type: "error",
    inputs: [
      { name: "token", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "cap", type: "uint256" },
    ],
  },
] as const;

export type TargetName = "achilles-seller" | "verified";

export type PayOutcome =
  | { outcome: "paid"; txHash: string; explorerUrl: string }
  | { outcome: "blocked"; reason: string };

export type GuardedPayResult = PayOutcome & {
  target: TargetName;
  address: Address;
};

export interface GuardedPayDeps {
  network: HederaNetwork;
  /** EVM addresses of the named targets the demo can pay. A target is offered only when present. */
  targets: Partial<Record<TargetName, Address>>;
  /**
   * Pays `to` through the guarded wallet with the server-held spender key. Returns the outcome; a
   * revert (an unverified target) comes back as `blocked`, never as a thrown error. Undefined when
   * the demo wallet is not configured, so the endpoint answers 503.
   */
  pay?: (to: Address) => Promise<PayOutcome>;
  /** Per key (IP + target) demo rate limit; `createRateLimit` from ajax/rate-limit. */
  rateLimit?: (key: string) => boolean;
}

const Body = z.object({ target: z.enum(["achilles-seller", "verified"]).optional() });

function clientIp(c: { req: { header: (k: string) => string | undefined } }): string {
  const fwd = c.req.header("x-forwarded-for");
  return fwd?.split(",")[0]?.trim() || "local";
}

/**
 * `POST /v1/demo/guarded-pay`: the headline Hedera gate demo. A buyer agent pays through
 * `SinonGuardedWallet` with the Achilles-Buyer key held on the server, never sent to the browser.
 * The body picks the target (Achilles-Seller, which the registry marks unsafe, or the verified
 * default seller); with no target it runs both so one call shows blocked against allowed. Testnet
 * only, rate limited per IP and target.
 */
export function guardedPayRoutes(deps: GuardedPayDeps) {
  const app = new Hono();
  const allow = deps.rateLimit ?? (() => true);

  app.post("/v1/demo/guarded-pay", async (c) => {
    if (deps.network === "hedera:mainnet") {
      return c.json({ error: "the guarded-pay demo is testnet only" }, 403);
    }
    if (!deps.pay) {
      return c.json({ error: "demo wallet not configured" }, 503);
    }

    const parsed = Body.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid body", issues: parsed.error.issues }, 400);

    const chosen: TargetName[] = parsed.data.target
      ? [parsed.data.target]
      : ["achilles-seller", "verified"];
    const available = chosen.filter((t): t is TargetName => Boolean(deps.targets[t]));
    if (available.length === 0) {
      return c.json({ error: "no demo target is configured" }, 503);
    }

    const ip = clientIp(c);
    for (const t of available) {
      if (!allow(`${ip}:${t}`)) return c.json({ error: "rate limited" }, 429);
    }

    const results: GuardedPayResult[] = [];
    for (const target of available) {
      const address = deps.targets[target] as Address;
      const outcome = await deps.pay(address);
      results.push({ target, address, ...outcome });
    }
    return c.json({ network: deps.network, results });
  });

  return app;
}

export interface GuardedPayerConfig {
  network: HederaNetwork;
  /** Achilles-Buyer private key (0x ECDSA), the wallet's spender. Missing => payer undefined. */
  buyerPrivateKey?: string;
  /** The deployed guarded wallet; defaults to the gate's wallet address on this network. */
  walletAddress?: string;
  /** The EVM address of the token to pay; defaults to USDC (`PRICE_ASSET`) in long-zero form. */
  tokenAddress?: string;
  /** Amount per payment in the token's smallest unit; defaults to 0.01 USDC. */
  amount?: string;
  evmRpcUrl?: string;
}

/** Decodes the revert name viem raises, so an unverified target reads as `TargetNotVerified`. */
function revertReason(err: unknown): string {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      return revert.data?.errorName ?? revert.reason ?? revert.shortMessage;
    }
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * Builds the real payer: a viem wallet on the Hedera EVM signed by the Achilles-Buyer key, calling
 * `SinonGuardedWallet.pay`. It simulates first so an unverified target comes back as `blocked`
 * with the revert name (no gas spent); a passing simulation then sends the payment. Returns
 * undefined when the key or the gate is missing, so the endpoint answers 503 rather than faking it.
 */
export function createGuardedPayer(
  cfg: GuardedPayerConfig,
): ((to: Address) => Promise<PayOutcome>) | undefined {
  const gate = HEDERA_GATE[cfg.network as GateNetwork];
  if (!gate || !cfg.buyerPrivateKey) return undefined;

  const wallet = (cfg.walletAddress as Address | undefined) ?? gate.wallet;
  const token = (cfg.tokenAddress as Address | undefined) ?? longZeroAddress("0.0.429274");
  const amount = BigInt(cfg.amount ?? "10000");
  const account = privateKeyToAccount(cfg.buyerPrivateKey as Hex);
  const transport = http(cfg.evmRpcUrl ?? gate.chain.rpcUrls.default.http[0]);
  const walletClient = createWalletClient({ account, chain: gate.chain, transport });
  const pub = createPublicClient({ chain: gate.chain, transport });
  const explorer = gate.chain.blockExplorers?.default.url ?? "https://hashscan.io/testnet";

  return async (to) => {
    try {
      await pub.simulateContract({
        account,
        address: wallet,
        abi: GUARDED_WALLET_ABI,
        functionName: "pay",
        args: [token, to, amount],
      });
    } catch (err) {
      return { outcome: "blocked", reason: revertReason(err) };
    }
    const hash = await walletClient.writeContract({
      address: wallet,
      abi: GUARDED_WALLET_ABI,
      functionName: "pay",
      args: [token, to, amount],
    });
    await pub.waitForTransactionReceipt({ hash });
    return { outcome: "paid", txHash: hash, explorerUrl: `${explorer}/transaction/${hash}` };
  };
}
