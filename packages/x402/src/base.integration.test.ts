// Pays a real Base Sepolia x402 route through PayAI. Runs only with BASE_IT=1.
// Needs BASE_PAY_TO (Inference Wallet) and BASE_BUYER_PRIVATE_KEY (holds Base Sepolia USDC).
import assert from "node:assert/strict";
import { test } from "node:test";
import { x402Client } from "@x402/core/client";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import { decodePaymentResponseHeader, wrapFetchWithPayment } from "@x402/fetch";
import { Hono } from "hono";
import { privateKeyToAccount } from "viem/accounts";
import { baseAccepts, createBaseSeller } from "./base.ts";
import { paymentMiddleware } from "./index.ts";

const enabled = process.env.BASE_IT === "1";

test("a Base Sepolia buyer pays USDC upfront through PayAI", { skip: !enabled }, async () => {
  const network = "eip155:84532" as const;
  const seller = createBaseSeller(network);
  let settledBeforeHandler = false;
  seller.onAfterSettle(async () => {
    settledBeforeHandler = true;
  });
  const app = new Hono();
  app.use(
    paymentMiddleware(
      {
        "GET /paid": {
          accepts: baseAccepts(network, process.env.BASE_PAY_TO as `0x${string}`, "10000"),
          description: "Sinon Base x402 integration test",
        },
      },
      seller,
    ),
  );
  app.get("/paid", (c) => c.json({ ok: true, settledBeforeHandler }));
  const appFetch = ((input: Request | string | URL, init?: RequestInit) =>
    app.request(input instanceof Request ? input : String(input), init)) as typeof fetch;

  assert.equal((await appFetch("http://sinon.test/paid")).status, 402);

  const signer = privateKeyToAccount(process.env.BASE_BUYER_PRIVATE_KEY as `0x${string}`);
  const client = registerExactEvmScheme(new x402Client(), { signer });
  const res = await wrapFetchWithPayment(appFetch, client)("http://sinon.test/paid");
  const body = (await res.json()) as { settledBeforeHandler: boolean };
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.settledBeforeHandler, true);
  const settlement = decodePaymentResponseHeader(res.headers.get("PAYMENT-RESPONSE") ?? "");
  assert.equal(settlement.success, true);
  console.log(`settled: https://sepolia.basescan.org/tx/${settlement.transaction}`);
});
