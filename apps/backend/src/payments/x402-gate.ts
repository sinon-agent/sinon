import type { HederaNetwork } from "@sinon/hedera";
import { hederaAccepts } from "@sinon/x402";
import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
} from "@x402/core/http";
import type { x402ResourceServer } from "@x402/core/server";
import type { Quote } from "../scans/pricing.ts";
import type { PaymentGate } from "../scans/routes.ts";

export interface X402GateConfig {
  network: HederaNetwork;
  /** Revenue Wallet that receives scan payments. */
  payTo: string;
  seller: Pick<
    x402ResourceServer,
    | "initialize"
    | "buildPaymentRequirementsFromOptions"
    | "createPaymentRequiredResponse"
    | "findMatchingRequirements"
    | "verifyPayment"
    | "settlePayment"
  >;
}

/**
 * Scan payments through the Hedera x402 seller (Blocky402). The price changes per scan, so the
 * requirements are built per request instead of from a static route table. Settlement happens
 * before the scan starts; a failed verify or settle never starts a job.
 */
export function x402Gate({ network, payTo, seller }: X402GateConfig): PaymentGate {
  let ready: Promise<void> | null = null;
  const init = () => {
    ready ??= seller.initialize().catch((err) => {
      ready = null;
      throw err;
    });
    return ready;
  };

  async function requirements(quote: Quote) {
    await init();
    return seller.buildPaymentRequirementsFromOptions(
      hederaAccepts(network, payTo, { usdc: quote.amount }),
      {} as never,
    );
  }

  const info = (quote: Quote, resource: string) => ({
    url: resource,
    description: `Sinon ${quote.package} scan`,
    mimeType: "application/json",
  });

  return {
    async required(quote, resource) {
      const reqs = await requirements(quote);
      const body = await seller.createPaymentRequiredResponse(reqs, info(quote, resource));
      return Response.json(body, {
        status: 402,
        headers: { "payment-required": encodePaymentRequiredHeader(body) },
      });
    },

    async settle(req, quote) {
      const header = req.headers.get("payment-signature") ?? req.headers.get("x-payment");
      if (!header) return { ok: false, reason: "no payment attached" };
      let payload: ReturnType<typeof decodePaymentSignatureHeader>;
      try {
        payload = decodePaymentSignatureHeader(header);
      } catch {
        return { ok: false, reason: "unreadable payment header" };
      }
      const reqs = await requirements(quote);
      const match = seller.findMatchingRequirements(reqs, payload);
      if (!match) return { ok: false, reason: "payment does not match the quoted price" };
      const verified = await seller.verifyPayment(payload, match);
      if (!verified.isValid) {
        return { ok: false, reason: `payment invalid: ${verified.invalidReason ?? "unknown"}` };
      }
      const settled = await seller.settlePayment(payload, match);
      if (!settled.success) {
        return { ok: false, reason: `settlement failed: ${settled.errorReason ?? "unknown"}` };
      }
      return {
        ok: true,
        payment: {
          txId: settled.transaction,
          network: match.network,
          asset: match.asset,
          amount: match.amount,
          ...(settled.payer ? { payer: settled.payer } : {}),
        },
        responseHeader: encodePaymentResponseHeader(settled),
      };
    },
  };
}
