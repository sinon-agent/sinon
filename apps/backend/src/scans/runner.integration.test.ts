// Proves the wired scan runner end to end: createRunner drives a real testnet settlement against
// Achilles-Seller through Blocky402, and returns Calchas's "fail" verdict with the live steps.
// Runs only with X402_IT=1. Needs BUYER_ACCOUNT_ID / BUYER_PRIVATE_KEY (ECDSA) for an account
// holding testnet HBAR; SELLER_PAY_TO is the credited seller account, distinct from the buyer.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScanEvent } from "@sinon/shared";
import { createSeller, HBAR, hederaAccepts } from "@sinon/x402";
import { createAchilles } from "../../../achilles/src/app.ts";
import type { RunContext } from "./routes.ts";
import { createRunner } from "./runner.ts";
import type { Scan } from "./store.ts";

const enabled = process.env.X402_IT === "1";
const env = (name: string) => process.env[name] ?? "";

test("the wired runner returns a proven verdict from one real settlement", {
  skip: !enabled,
}, async () => {
  const network = "hedera:testnet" as const;
  const buyer = env("BUYER_ACCOUNT_ID");
  assert.ok(buyer, "BUYER_ACCOUNT_ID is required");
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

  const events: Omit<ScanEvent, "scanId" | "ts">[] = [];
  const ctx: RunContext = { emit: async (e) => void events.push(e) };
  const scan = {
    id: "sc_it",
    target: { endpoint: "http://achilles.test/api/data" },
  } as unknown as Scan;

  const runner = createRunner({
    network,
    accountId: buyer,
    privateKey: env("BUYER_PRIVATE_KEY"),
    assets: [HBAR],
    maxPerPayment: "10000000",
    replays: 3,
    fetch: appFetch,
  });

  const result = await runner(scan, ctx);
  const report = result.report as {
    calchas?: { evidence: { summary: string; explorerUrl?: string } };
  };
  console.log(`runner verdict: ${result.verdict}`);
  if (report.calchas) {
    console.log(`calchas: ${report.calchas.evidence.summary}`);
    if (report.calchas.evidence.explorerUrl) {
      console.log(`settlement: ${report.calchas.evidence.explorerUrl}`);
    }
  }

  assert.equal(result.verdict, "fail", "the deliberate replay bug is proven");
  assert.deepEqual(result.findings, ["patroclus"]);
  assert.ok(
    events.some((e) => e.agent === "calchas" && e.step === "verdict" && e.status === "done"),
    "the live verdict step is emitted",
  );
});
