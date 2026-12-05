import type { PaymentOption } from "@x402/core/http";
import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";

/** Base networks Sinon accepts USDC on: Sepolia for testing, mainnet for Deep Scan. */
export type BaseNetwork = "eip155:84532" | "eip155:8453";

export const PAYAI_URL = "https://facilitator.payai.network";

/** Turns USDC atomic units (6 decimals) into the exact dollar string x402 money prices take. */
export function usdcToMoney(atomic: string | bigint): string {
  const v = BigInt(atomic);
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, "0");
  return `$${whole}.${frac}`;
}

/** Registers USDC-on-Base (EIP-3009, settled by PayAI) on a resource server. */
export function addBase(server: x402ResourceServer, network: BaseNetwork): x402ResourceServer {
  return server.register(network, new ExactEvmScheme());
}

/** A seller that accepts Base only (PayAI). Use `createSeller` + `addBase` to take both chains. */
export function createBaseSeller(
  network: BaseNetwork,
  facilitatorUrl = PAYAI_URL,
): x402ResourceServer {
  return addBase(
    new x402ResourceServer(new HTTPFacilitatorClient({ url: facilitatorUrl })),
    network,
  );
}

/** One upfront USDC option on Base, paid to Sinon's Inference Wallet. */
export function baseAccepts(
  network: BaseNetwork,
  payTo: `0x${string}`,
  usdcAtomic: string,
  maxTimeoutSeconds = 120,
): PaymentOption {
  return {
    scheme: "exact",
    network,
    payTo,
    price: usdcToMoney(usdcAtomic),
    maxTimeoutSeconds,
    extra: { paymentFlow: "upfront" },
  };
}
