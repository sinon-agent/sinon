import type { HederaNetwork } from "@sinon/hedera";
import type { PaymentOption } from "@x402/core/http";
import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { BLOCKY402_URL, HBAR, USDC, USDC_DECIMALS } from "./assets.ts";

export interface SellerConfig {
  network: HederaNetwork;
  /** Defaults to Blocky402 for the network. */
  facilitatorUrl?: string;
}

/** A resource server that accepts Hedera `exact` payments through Blocky402. */
export function createSeller({ network, facilitatorUrl }: SellerConfig): x402ResourceServer {
  const facilitator = new HTTPFacilitatorClient({ url: facilitatorUrl ?? BLOCKY402_URL[network] });
  return new x402ResourceServer(facilitator).register(
    network,
    new ExactHederaScheme({
      defaultAssets: { [network]: { asset: USDC[network], decimals: USDC_DECIMALS } },
    }),
  );
}

export interface HederaPrice {
  /** USDC in its smallest unit (6 decimals). */
  usdc: string;
  /** Optional HBAR alternative in tinybars, offered after USDC (Quick Scan). */
  hbarTinybar?: string;
}

/**
 * Payment options for one priced resource. USDC comes first. Every option uses the `upfront`
 * flow: the facilitator settles before the handler runs, so no work starts before money lands.
 */
export function hederaAccepts(
  network: HederaNetwork,
  payTo: string,
  price: HederaPrice,
  maxTimeoutSeconds = 120,
): PaymentOption[] {
  const option = (asset: string, amount: string): PaymentOption => ({
    scheme: "exact",
    network,
    payTo,
    price: { asset, amount },
    maxTimeoutSeconds,
    extra: { paymentFlow: "upfront" },
  });
  const accepts = [option(USDC[network], price.usdc)];
  if (price.hbarTinybar) accepts.push(option(HBAR, price.hbarTinybar));
  return accepts;
}
