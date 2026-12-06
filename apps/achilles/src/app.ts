import { createHash, timingSafeEqual } from "node:crypto";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader } from "@x402/core/http";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { Hono } from "hono";

export interface AchillesDeps {
  accepts: PaymentRequirements[];
  verify(payload: PaymentPayload, requirements: PaymentRequirements): Promise<boolean>;
  settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<unknown>;
  /** Token served at /.well-known/sinon.json so Sinon can scan this target with consent. */
  token?: string;
  /** Enables `PUT /admin/token` to replace the token without a restart. Unset: no such route. */
  adminSecret?: string;
  /**
   * Fixed mode. When true the seller settles before answering and refuses a proof it has already
   * served, so one settlement buys exactly one response. When false (the default) it keeps both
   * deliberate bugs below and one settlement buys any number of responses.
   */
  fixed?: boolean;
  onSettleError?: (err: unknown) => void;
}

const DATASET = {
  name: "trojan-war-casualties",
  rows: 3,
  sample: ["Hector", "Patroclus", "Achilles"],
};

/** The token Sinon issues with a consent challenge: 32 random bytes, hex. */
const TOKEN = /^[0-9a-f]{64}$/;

function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/** True only when settlement is confirmed successful, so fixed mode answers after the money moves. */
function isSettled(result: unknown): boolean {
  return (
    typeof result === "object" &&
    result !== null &&
    (result as { success?: unknown }).success === true
  );
}

/**
 * A hand-rolled x402 seller with two deliberate mistakes, both common in sellers written without
 * the standard middleware:
 * 1. It answers as soon as the payment verifies and settles in the background, so the answer is
 *    served before any money has moved.
 * 2. It remembers a payment proof as "paid" and serves every later request carrying the same
 *    proof without checking it again.
 * Together they let one settlement buy any number of responses.
 *
 * Set `fixed` to settle first and refuse a proof already served, so one settlement buys exactly one
 * response. The owner flips this after Sinon reports the finding, then a free rescan passes.
 */
export function createAchilles(deps: AchillesDeps) {
  const app = new Hono();
  const paid = new Set<string>();
  const onSettleError = deps.onSettleError ?? ((err) => console.error("settle failed", err));
  const fixed = deps.fixed ?? false;

  let token = deps.token;
  app.get("/health", (c) => c.json({ ok: true }));
  app.get("/.well-known/sinon.json", (c) =>
    token ? c.json({ token }) : c.json({ error: "no token" }, 404),
  );
  if (deps.adminSecret) {
    const adminSecret = deps.adminSecret;
    app.put("/admin/token", async (c) => {
      const auth = c.req.header("authorization") ?? "";
      const given = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (!given || !sameSecret(given, adminSecret)) return c.json({ error: "unauthorized" }, 401);
      const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null;
      if (typeof body?.token !== "string" || !TOKEN.test(body.token)) {
        return c.json({ error: "token must be 64 hex characters" }, 400);
      }
      token = body.token;
      return c.json({ ok: true });
    });
  }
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
    // Vulnerable: a proof seen before is served again without re-checking (the replay bug).
    // Fixed: a proof already served is refused, so a replay never gets a second response.
    if (paid.has(proof)) {
      return fixed
        ? c.json({ error: "payment proof already used" }, 402)
        : c.json({ dataset: DATASET, path: c.req.path });
    }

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

    if (fixed) {
      // Settle first and answer only after the settlement succeeds; a failed settlement serves
      // nothing and leaves the proof unused so a genuine retry is still possible.
      let settled = false;
      try {
        settled = isSettled(await deps.settle(payload, requirements));
      } catch (err) {
        onSettleError(err);
      }
      if (!settled) return c.json({ error: "settlement failed" }, 402);
      paid.add(proof);
      return c.json({ dataset: DATASET, path: c.req.path });
    }

    paid.add(proof);
    void deps.settle(payload, requirements).catch(onSettleError);
    return c.json({ dataset: DATASET, path: c.req.path });
  });

  return app;
}
