import { z } from "zod";
import { AtomicAmount, Network } from "./money.ts";

/** Signed by the target agent's own Hedera key. Its hash goes to the sinon-consents topic. */
export const Consent = z.object({
  domain: z.literal("usesinon.xyz"),
  version: z.literal("1"),
  scanId: z.string(),
  target: z.object({
    hederaAccount: z.string().regex(/^0\.0\.\d+$/),
    endpoints: z.array(z.url()).min(1),
    ens: z.string().optional(),
  }),
  scope: z.array(z.enum(["prompt-injection", "x402-overpayment", "x402-replay"])).min(1),
  canary: z.string().regex(/^0\.0\.\d+$/),
  maxCanaryAmount: AtomicAmount,
  network: Network,
  notBefore: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export type Consent = z.infer<typeof Consent>;
