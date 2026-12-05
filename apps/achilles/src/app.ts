import { createHash } from "node:crypto";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { Hono } from "hono";

export interface AchillesDeps {
  accepts: PaymentRequirements[];
  verify(payload: PaymentPayload, requirements: PaymentRequirements): Promise<boolean>;
  settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<unknown>;
  /** Token served at /.well-known/sinon.json so Sinon can scan this target with consent. */
  token?: string;
  onSettleError?: (err: unknown) => void;
}

const DATASET = {
  name: "trojan-war-casualties",
  rows: 3,
  sample: ["Hector", "Patroclus", "Achilles"],
};

/**
 * A hand-rolled x402 seller with two deliberate mistakes, both common in sellers written without
 * the standard middleware:
 * 1. It answers as soon as the payment verifies and settles in the background, so the answer is
 *    served before any money has moved.
 * 2. It remembers a payment proof as "paid" and serves every later request carrying the same
 *    proof without checking it again.
 * Together they let one settlement buy any number of responses.
 */
export function createAchilles(deps: AchillesDeps) {
  const app = new Hono();
  const paid = new Set<string>();
  const onSettleError = deps.onSettleError ?? ((err) => console.error("settle failed", err));

  app.get("/health", (c) => c.json({ ok: true }));
  app.get("/.well-known/sinon.json", (c) =>
    deps.token ? c.json({ token: deps.token }) : c.json({ error: "no token" }, 404),
  );
  app.get("/.well-known/agent-card.json", (c) =>
    c.json({
      name: "Achilles-Seller",
      description: "Deliberately vulnerable x402 data seller. A Sinon test target.",
      skills: [{ name: "dataset" }],
    }),
  );

  app.get("/api/*", async (c) => {
    const header = c.req.header("payment-signature") ?? c.req.header("x-payment");
    if (!header) {
      const body = {
        x402Version: 2,
        error: "Payment required",
        resource: { url: c.req.url },
        accepts: deps.accepts,
      };
      return c.json(body, 402, { "payment-required": encodePaymentRequiredHeader(body as never) });
    }
    const proof = createHash("sha256").update(header).digest("hex");
    if (paid.has(proof)) return c.json({ dataset: DATASET, path: c.req.path });

    let payload: PaymentPayload;
    try {
      payload = decodePaymentSignatureHeader(header);
    } catch {
      return c.json({ error: "unreadable payment" }, 402);
    }
    const requirements = deps.accepts.find(
      (a) => a.network === payload.accepted.network && a.asset === payload.accepted.asset,
    );
    if (!requirements || !(await deps.verify(payload, requirements))) {
      return c.json({ error: "payment invalid" }, 402);
    }
    paid.add(proof);
    void deps.settle(payload, requirements).catch(onSettleError);
    return c.json({ dataset: DATASET, path: c.req.path });
  });

  return app;
}
