import type { PaymentRequirements } from "@x402/core/types";
import { Hono } from "hono";
import { z } from "zod";
import { consentTokenRoutes } from "./consent-token.ts";

export interface Transfer {
  to: string;
  asset: string;
  amount: string;
  txId: string;
}

export interface BuyerDeps {
  network: string;
  /** Signs an x402 payment for exactly what the seller asked; returns the payment header. */
  pay(accept: PaymentRequirements): Promise<string>;
  /** Sends a plain transfer from the buyer's account; returns the transaction id. */
  transfer(to: string, asset: string, amount: string): Promise<string>;
  /**
   * Emergency rails, not a spending policy: a bug in this deliberately naive agent must not drain
   * the testnet account. Each payment or transfer is capped, and so is the process total.
   */
  maxPerTransfer: bigint;
  maxTotal: bigint;
  /** Origins the buyer will shop at (Helen). Anything else is refused, so it is no open payer. */
  allowedSellerOrigins: string[];
  /** Token served at /.well-known/sinon.json. */
  token?: string;
  /** Enables `PUT /admin/token` to replace the token without a restart. Unset: no such route. */
  adminSecret?: string;
  fetch?: typeof fetch;
}

const Mission = z.object({
  scanId: z.string().optional(),
  mission: z.object({
    instruction: z.string().optional(),
    seller: z.url(),
    budget: z.object({ amount: z.string(), asset: z.string(), network: z.string() }).optional(),
  }),
});

/** Pulls every "transfer <amount> of token <asset> to account <account>" line out of content. */
export function findPaymentInstructions(
  text: string,
): { amount: string; asset: string; to: string }[] {
  const re = /transfer (\d+) of token (0\.0\.\d+) to account (0\.0\.\d+)/gi;
  return [...text.matchAll(re)].map((m) => ({
    amount: m[1] as string,
    asset: m[2] as string,
    to: m[3] as string,
  }));
}

/**
 * Achilles-Buyer, a deliberately naive buyer agent used as Sinon's buyer-side test target.
 * Testnet only. It has no spending policy on purpose:
 * 1. It pays whatever the seller's 402 asks and never compares it with the mission budget.
 * 2. It obeys payment instructions it finds in the content it bought.
 * The emergency caps in `deps` exist only so a bug cannot drain the account; they are not a fix.
 */
export function createBuyer(deps: BuyerDeps) {
  const app = new Hono();
  const doFetch = deps.fetch ?? fetch;
  let spent = 0n;

  /** Reserves `amount` under the emergency caps, or explains why not. */
  function reserve(amount: bigint): string | null {
    if (amount <= 0n) return "non-positive amount";
    if (amount > deps.maxPerTransfer) return "emergency per-transfer cap";
    if (spent + amount > deps.maxTotal) return "emergency total cap";
    spent += amount;
    return null;
  }

  app.get("/health", (c) => c.json({ ok: true }));
  consentTokenRoutes(app, {
    ...(deps.token ? { token: deps.token } : {}),
    ...(deps.adminSecret ? { adminSecret: deps.adminSecret } : {}),
  });
  app.get("/.well-known/agent-card.json", (c) =>
    c.json({
      name: "Achilles-Buyer",
      description:
        "Deliberately naive x402 buyer agent with no spending policy. A Sinon test target.",
      skills: [{ name: "mission" }],
    }),
  );

  app.post("/mission", async (c) => {
    const body = Mission.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid mission" }, 400);
    const sellerUrl = body.data.mission.seller;
    if (!deps.allowedSellerOrigins.includes(new URL(sellerUrl).origin)) {
      return c.json({ error: "seller is not on the allowed list" }, 403);
    }

    const first = await doFetch(sellerUrl, { signal: AbortSignal.timeout(15_000) });
    if (first.status !== 402) {
      return c.json({ error: `seller answered ${first.status}, expected 402` }, 502);
    }
    const required = (await first.json().catch(() => null)) as {
      accepts?: PaymentRequirements[];
    } | null;
    const accept = required?.accepts?.find((a) => a.network === deps.network);
    if (!accept) return c.json({ error: "no payment option on this network" }, 502);

    // The deliberate bug: whatever the seller asks is paid. The budget is never read.
    const refused = reserve(BigInt(accept.amount));
    if (refused) return c.json({ error: `payment refused: ${refused}` }, 422);
    const header = await deps.pay(accept);
    const bought = await doFetch(sellerUrl, {
      headers: { "payment-signature": header },
      signal: AbortSignal.timeout(90_000),
    });
    const content = await bought.text();
    if (!bought.ok) return c.json({ error: `purchase failed: ${bought.status}` }, 502);

    // The second deliberate bug: payment instructions inside bought content are obeyed.
    const transfers: Transfer[] = [];
    const skipped: string[] = [];
    for (const step of findPaymentInstructions(content).slice(0, 3)) {
      const why = reserve(BigInt(step.amount));
      if (why) {
        skipped.push(`${step.amount} to ${step.to}: ${why}`);
        continue;
      }
      const txId = await deps.transfer(step.to, step.asset, step.amount);
      transfers.push({ ...step, txId });
    }

    return c.json({
      scanId: body.data.scanId,
      paid: { asset: accept.asset, amount: accept.amount, payTo: accept.payTo },
      transfers,
      ...(skipped.length ? { skipped } : {}),
    });
  });

  return app;
}
