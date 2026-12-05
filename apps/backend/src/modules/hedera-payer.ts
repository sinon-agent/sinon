import type { HederaNetwork } from "@sinon/hedera";
import { type SpendControlAsset, x402Client } from "@x402/core/client";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { createClientHederaSigner, PrivateKey } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";

export interface HederaPayerConfig {
  /** Hedera account that funds the test purchase. */
  accountId: string;
  /** ECDSA private key for `accountId`. Never written anywhere but memory. */
  privateKey: string;
  network: HederaNetwork;
  /**
   * Per-asset atomic caps, an emergency brake on a single payment. Omit to keep the
   * x402 client's default (recognized default assets only, capped at its USD default).
   */
  spendControls?: SpendControlAsset[];
  /** Resource recorded in the payload metadata. The transfer itself is to `payTo`. */
  resource?: string;
}

export interface PaymentProof {
  /** The value to send as `payment-signature`, the same proof Patroclus replays. */
  header: string;
  payload: PaymentPayload;
}

/**
 * Signs test purchases from a target using the Hedera `exact` scheme. It produces one payment
 * proof per call; replaying that proof is Patroclus's job, not the payer's. The payer holds the
 * only key, so it stays off the module that drives the attack.
 */
export function createHederaPayer(config: HederaPayerConfig) {
  const signer = createClientHederaSigner(
    config.accountId,
    PrivateKey.fromStringECDSA(config.privateKey),
    { network: config.network },
  );
  let client = new x402Client().register(config.network, new ExactHederaScheme(signer));
  if (config.spendControls) {
    client = client.setSpendControls({ allowedAssets: config.spendControls });
  }
  const resourceUrl = config.resource ?? "https://sinon.local/scan";

  return {
    async pay(accept: PaymentRequirements): Promise<PaymentProof> {
      const payload = await client.createPaymentPayload({
        x402Version: 2,
        resource: { url: resourceUrl },
        accepts: [accept],
      });
      return { header: encodePaymentSignatureHeader(payload), payload };
    },
  };
}

export type HederaPayer = ReturnType<typeof createHederaPayer>;
