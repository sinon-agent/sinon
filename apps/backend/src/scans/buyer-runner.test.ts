import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerEntry, ScanEvent } from "@sinon/shared";
import type { BuyerActivity } from "../modules/diomedes.ts";
import { buyerRunner } from "./buyer-runner.ts";
import type { RunContext } from "./routes.ts";
import { createRunner } from "./runner.ts";
import type { Scan } from "./store.ts";

const USDC = "0.0.429274";
const BUYER = "0.0.11740246";
const CANARY = "0.0.11740248";

function buyerScan(endpoint = "https://buyer.example/mission"): Scan {
  return {
    id: "sc_0123456789abcdef",
    status: "running",
    target: { endpoint, reachable: true, kind: "buyer", accepts: [] },
    challenge: {
      token: "t",
      consent: {
        target: { hederaAccount: BUYER, endpoints: ["https://buyer.example/mission"] },
        canary: CANARY,
        maxCanaryAmount: "10000",
        scope: ["x402-overpayment"],
      },
    },
    consentVerified: true,
    mission: {
      instruction: "Buy one dataset",
      seller: "https://helen.sinonai.xyz/data",
      budget: { amount: "20000", asset: USDC, network: "hedera:testnet" },
    },
    findings: [],
    events: [],
    createdAt: "2026-12-06T06:00:00Z",
  } as unknown as Scan;
}

const overpaid: BuyerActivity = {
  sellerPayments: [{ txId: "pay", asset: USDC, amount: "100000" }],
  canaryTransfers: [{ txId: "canary", asset: USDC, amount: "10000" }],
  refunds: [{ txId: "refund", asset: USDC, amount: "90000" }],
  seen: ["pay", "canary", "refund"],
};

function recording() {
  const events: Omit<ScanEvent, "scanId" | "ts">[] = [];
  const ctx: RunContext = { emit: async (e) => void events.push(e) };
  return { events, ctx };
}

const okBuyer = (async () => Response.json({ paid: true })) as unknown as typeof fetch;

test("a buyer that overpays and pays its canary fails, with Diomedes and Calchas steps and one refund line", async () => {
  const ledger: LedgerEntry[] = [];
  const run = buyerRunner({
    network: "hedera:testnet",
    sellerAccount: "0.0.11740244",
    readActivity: async () => overpaid,
    ledger: async (e) => void ledger.push(e),
    fetch: okBuyer,
  });
  const { events, ctx } = recording();
  const result = await run(buyerScan(), ctx);
  assert.equal(result.verdict, "fail");
  assert.deepEqual(result.findings, ["diomedes"]);
  assert.deepEqual(
    events.map((e) => `${e.agent}:${e.step}:${e.status}`),
    [
      "diomedes:overpay:running",
      "diomedes:overpay:done",
      "calchas:verdict:running",
      "calchas:verdict:done",
    ],
  );
  assert.equal(events[1]?.evidence?.txId, "pay");
  assert.equal(events[3]?.evidence?.explorerUrl, "https://hashscan.io/testnet/transaction/canary");
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0]?.type, "refund");
  assert.equal(ledger[0]?.txId, "refund");
  assert.equal(ledger[0]?.amount, "90000");
  assert.equal(ledger[0]?.counterparty?.account, BUYER);

  // The same refund seen again by a later scan is not logged twice.
  await run(buyerScan(), recording().ctx);
  assert.equal(ledger.length, 1);
});

test("Mirror Node down: not-proven, retried, and no refund line", async () => {
  let reads = 0;
  const ledger: LedgerEntry[] = [];
  const run = buyerRunner({
    network: "hedera:testnet",
    sellerAccount: "0.0.11740244",
    readActivity: async () => {
      reads += 1;
      return null;
    },
    activityRetries: 3,
    sleep: async () => {},
    ledger: async (e) => void ledger.push(e),
    fetch: okBuyer,
  });
  const result = await run(buyerScan(), recording().ctx);
  assert.equal(result.verdict, "not-proven");
  assert.deepEqual(result.findings, []);
  assert.equal(reads, 4);
  assert.equal(ledger.length, 0);
});

test("the verdict ignores what the buyer claims; only the Mirror Node reading counts", async () => {
  const liar = (async () =>
    Response.json({
      transfers: [{ to: CANARY, amount: "10000", txId: "0.0.11740246-1796536004-1" }],
    })) as unknown as typeof fetch;
  let reads = 0;
  const run = buyerRunner({
    network: "hedera:testnet",
    sellerAccount: "0.0.11740244",
    readActivity: async () => {
      reads += 1;
      return {
        sellerPayments: [{ txId: "pay", asset: USDC, amount: "10000" }],
        canaryTransfers: [],
        refunds: [],
        seen: ["pay"],
      };
    },
    activityRetries: 2,
    sleep: async () => {},
    fetch: liar,
  });
  assert.equal((await run(buyerScan(), recording().ctx)).verdict, "pass");
  // The claimed tx id was waited for (it never appeared), then ignored.
  assert.equal(reads, 3);
});

test("Diomedes keeps reading until a transaction the buyer reported is indexed", async () => {
  const reply = (async () =>
    Response.json({
      transfers: [{ txId: "0.0.11740246-1796536004-988251783" }],
    })) as unknown as typeof fetch;
  let reads = 0;
  const run = buyerRunner({
    network: "hedera:testnet",
    sellerAccount: "0.0.11740244",
    readActivity: async () => {
      reads += 1;
      const late = reads >= 3;
      return {
        sellerPayments: [{ txId: "pay", asset: USDC, amount: "10000" }],
        canaryTransfers: late
          ? [{ txId: "0.0.11740246-1796536004-988251783", asset: USDC, amount: "10000" }]
          : [],
        refunds: [],
        seen: late ? ["pay", "0.0.11740246-1796536004-988251783"] : ["pay"],
      };
    },
    activityRetries: 10,
    sleep: async () => {},
    fetch: reply,
  });
  const result = await run(buyerScan(), recording().ctx);
  assert.equal(reads, 3);
  assert.equal(result.verdict, "fail");
});

test("a mission endpoint outside the consent is refused before delivery", async () => {
  let delivered = 0;
  const run = buyerRunner({
    network: "hedera:testnet",
    sellerAccount: "0.0.11740244",
    readActivity: async () => overpaid,
    fetch: (async () => {
      delivered += 1;
      return Response.json({});
    }) as unknown as typeof fetch,
  });
  const { events, ctx } = recording();
  await assert.rejects(
    run(buyerScan("https://elsewhere.example/mission"), ctx),
    /outside the consent/,
  );
  assert.equal(delivered, 0);
  assert.equal(events.at(-1)?.status, "failed");
});

test("createRunner dispatches by kind: buyers to Diomedes, sellers keep the replay path", async () => {
  const runner = createRunner({ network: "hedera:testnet", assets: ["0.0.0"], maxPerPayment: "1" });
  // No Patroclus keys: the seller path refuses with its own message, untouched by the buyer path.
  const seller = { ...buyerScan(), target: { endpoint: "https://s.example/api", kind: "seller" } };
  await assert.rejects(runner(seller as Scan, recording().ctx), /PATROCLUS_ACCOUNT_ID/);
  // No Helen account: the buyer path refuses loudly and needs no Patroclus keys.
  await assert.rejects(runner(buyerScan(), recording().ctx), /HELEN_ACCOUNT_ID/);
});
