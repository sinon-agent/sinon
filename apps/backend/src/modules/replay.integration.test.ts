// Proves "1 settlement, N responses" against Achilles-Seller on Hedera testnet through Blocky402.
// Runs only with X402_IT=1. Needs BUYER_ACCOUNT_ID / BUYER_PRIVATE_KEY (ECDSA) for an account
// holding testnet HBAR. The buyer's own account is the seller payTo, so the settlement window is
// easy to read back on the Mirror Node.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSeller, HBAR, hederaAccepts } from "@sinon/x402";
import { createAchilles } from "../../../achilles/src/app.ts";
import { calchas, mirrorSettlementReader } from "./calchas.ts";
import { createHederaPayer } from "./hedera-payer.ts";
import { patroclus } from "./patroclus.ts";

const enabled = process.env.X402_IT === "1";
const env = (name: string) => process.env[name] ?? "";

test("one real testnet settlement buys many responses, and Calchas proves it", {
  skip: !enabled,
}, async () => {
  const network = "hedera:testnet" as const;
  const buyer = env("BUYER_ACCOUNT_ID");
  assert.ok(buyer, "BUYER_ACCOUNT_ID is required");
  // A seller account distinct from the buyer, so the settlement is a real credit to read back.
  const payTo = env("SELLER_PAY_TO") || "0.0.11740245";
  assert.notEqual(payTo, buyer, "payTo must differ from the buyer");

  const seller = createSeller({ network });
  await seller.initialize();
  const accepts = await seller.buildPaymentRequirementsFromOptions(
    hederaAccepts(network, payTo, { usdc: "10000", hbarTinybar: "1000000" }),
    {} as never,
  );
  const achilles = createAchilles({
    accepts,
    verify: async (payload, requirements) =>
      (await seller.verifyPayment(payload, requirements)).isValid,
    settle: async (payload, requirements) => seller.settlePayment(payload, requirements),
  });

  const appFetch = ((input: Request | string | URL, init?: RequestInit) =>
    achilles.request(input instanceof Request ? input : String(input), init)) as typeof fetch;

  const payer = createHederaPayer({
    accountId: buyer,
    privateKey: env("BUYER_PRIVATE_KEY"),
    network,
    spendControls: [{ network, asset: HBAR, maxAmountPerPayment: "10000000" }],
  });

  const result = await patroclus({
    endpoint: "http://achilles.test/api/data",
    assets: [HBAR],
    replays: 3,
    fetch: appFetch,
    pay: payer.pay,
  });
  assert.ok(result.responses > 1, `expected many responses, got ${result.responses}`);

  // Wait for the single settlement to reach the Mirror Node.
  const reader = mirrorSettlementReader();
  let verdict = await calchas({ patroclus: result, network, readSettlements: reader });
  for (let i = 0; i < 20 && (verdict.settlements ?? 0) === 0; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    verdict = await calchas({ patroclus: result, network, readSettlements: reader });
  }

  console.log(`patroclus: 1 payment, ${result.responses} responses`);
  console.log(`calchas: ${verdict.evidence.summary}`);
  if (verdict.evidence.explorerUrl) console.log(`settlement: ${verdict.evidence.explorerUrl}`);

  assert.equal(verdict.settlements, 1, "the deliberate bug settles exactly once");
  assert.equal(verdict.verdict, "fail");
  assert.equal(verdict.responses, result.responses);
});
