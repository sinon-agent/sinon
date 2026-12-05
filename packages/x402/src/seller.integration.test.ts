// Pays a real Hedera testnet x402 route through Blocky402. Runs only with X402_IT=1.
// Needs SELLER_ACCOUNT_ID (payTo) and BUYER_ACCOUNT_ID / BUYER_PRIVATE_KEY (an account holding HBAR).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient, readLedger, writeLedger } from "@sinon/hedera";
import type { LedgerEntry } from "@sinon/shared";
import { x402Client } from "@x402/core/client";
import { decodePaymentResponseHeader, wrapFetchWithPayment } from "@x402/fetch";
import { createClientHederaSigner, PrivateKey } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { Hono } from "hono";
import { HBAR, USDC } from "./assets.ts";
import { paymentMiddleware } from "./index.ts";
import { recordRevenue } from "./ledger.ts";
import { createSeller, hederaAccepts } from "./seller.ts";

const enabled = process.env.X402_IT === "1";
// PAY_ASSET=usdc pays the USDC option (needs testnet USDC); default pays the HBAR option.
const payAsset = process.env.PAY_ASSET === "usdc" ? USDC["hedera:testnet"] : HBAR;
const env = (name: string) => process.env[name] ?? "";

test("a testnet buyer pays upfront and the handler runs after settle", {
  skip: !enabled,
}, async () => {
  const network = "hedera:testnet" as const;
  const seller = createSeller({ network });
  let settledBeforeHandler = false;
  seller.onAfterSettle(async () => {
    settledBeforeHandler = true;
  });
  // Optional: write the revenue line to a real ledger topic (needs the seller's key).
  const topicId = env("LEDGER_TOPIC_ID");
  let written: LedgerEntry | undefined;
  const cleanup: Array<() => void> = [];
  if (topicId) {
    const hcs = createClient({
      network,
      accountId: env("SELLER_ACCOUNT_ID"),
      privateKey: env("SELLER_PRIVATE_KEY"),
    });
    cleanup.push(() => hcs.close());
    recordRevenue(
      seller,
      () => ({ purpose: "integration-test" }),
      async (entry) => {
        written = entry;
        await writeLedger(hcs, network, topicId, entry);
      },
    );
  }

  const app = new Hono();
  app.use(
    paymentMiddleware(
      {
        "GET /paid": {
          accepts: hederaAccepts(network, env("SELLER_ACCOUNT_ID"), {
            usdc: "10000",
            hbarTinybar: "1000000",
          }),
          description: "Sinon x402 integration test",
        },
      },
      seller,
    ),
  );
  app.get("/paid", (c) => c.json({ ok: true, settledBeforeHandler }));

  // Requests go straight into the Hono app; the facilitator calls still hit Blocky402 testnet.
  const appFetch = ((input: Request | string | URL, init?: RequestInit) =>
    app.request(input instanceof Request ? input : String(input), init)) as typeof fetch;
  const url = "http://sinon.test/paid";

  try {
    const unpaid = await appFetch(url);
    assert.equal(unpaid.status, 402);

    const signer = createClientHederaSigner(
      env("BUYER_ACCOUNT_ID"),
      PrivateKey.fromStringECDSA(env("BUYER_PRIVATE_KEY")),
      { network },
    );
    const client = new x402Client()
      .register(network, new ExactHederaScheme(signer))
      .setSpendControls({
        allowedAssets: [{ network, asset: HBAR, maxAmountPerPayment: "1000000" }],
      })
      .registerPolicy((_v, reqs) => reqs.filter((r) => r.asset === payAsset));
    const paidFetch = wrapFetchWithPayment(appFetch, client);

    const res = await paidFetch(url);
    const body = (await res.json()) as { ok: boolean; settledBeforeHandler: boolean };
    assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.settledBeforeHandler, true, "upfront: settle must happen before the handler");

    const header = res.headers.get("PAYMENT-RESPONSE");
    assert.ok(header, "PAYMENT-RESPONSE header");
    const settlement = decodePaymentResponseHeader(header);
    assert.equal(settlement.success, true);
    console.log(`settled: https://hashscan.io/testnet/transaction/${settlement.transaction}`);

    if (topicId) {
      assert.equal(written?.txId, settlement.transaction);
      let found = false;
      for (let i = 0; i < 20 && !found; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const records = await readLedger({ network, topicId, limit: 20 });
        found = records.some((r) => r.entry.txId === settlement.transaction);
      }
      assert.ok(found, "revenue line is on the ledger topic");
      console.log(`ledger: https://hashscan.io/testnet/topic/${topicId}`);
    }
  } finally {
    for (const close of cleanup) close();
  }
});
