import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerEntry, ScanEvent } from "@sinon/shared";
import { encodePaymentResponseHeader } from "@x402/core/http";
import { replayRunner } from "./replay-runner.ts";
import type { RunContext } from "./routes.ts";
import type { Scan } from "./store.ts";

type Emitted = Omit<ScanEvent, "scanId" | "ts">;

const PURCHASE_TX = "0.0.7162784-1796527739-512436242";

function vulnerableTarget() {
  const accepts = [
    {
      scheme: "exact",
      network: "hedera:testnet",
      asset: "0.0.0",
      amount: "10000000",
      payTo: "0.0.11740245",
      maxTimeoutSeconds: 120,
      extra: {},
    },
  ];
  let settled = false;
  return (async (_input: Request | string | URL, init?: RequestInit) => {
    const hasProof = Boolean(
      (init?.headers as Record<string, string> | undefined)?.["payment-signature"],
    );
    if (!hasProof) return new Response(JSON.stringify({ accepts }), { status: 402 });
    // The seller settles the first paid request, then serves replays without settling.
    if (!settled) {
      settled = true;
      return new Response(JSON.stringify({ dataset: "ok" }), {
        status: 200,
        headers: {
          "payment-response": encodePaymentResponseHeader({
            success: true,
            transaction: PURCHASE_TX,
            network: "hedera:testnet",
          }),
        },
      });
    }
    return new Response(JSON.stringify({ dataset: "ok" }), { status: 200 });
  }) as unknown as typeof fetch;
}

test("the runner emits the live steps and returns Calchas's proven verdict", async () => {
  const events: Emitted[] = [];
  const ctx: RunContext = { emit: async (e) => void events.push(e) };
  const scan = { target: { endpoint: "http://target.test/api/data" } } as unknown as Scan;

  const runner = replayRunner({
    network: "hedera:testnet",
    assets: ["0.0.0"],
    replays: 2,
    fetch: vulnerableTarget(),
    pay: async () => ({ header: "PROOF" }),
    readSettlements: async () => ({ settlements: 1, txIds: ["0.0.1-1700000000-000000001"] }),
  });

  const result = await runner(scan, ctx);

  assert.equal(result.verdict, "fail");
  assert.deepEqual(result.findings, ["patroclus"]);
  assert.ok(result.report, "report carries the Patroclus and Calchas detail");

  assert.deepEqual(
    events.map((e) => `${e.agent}:${e.step}:${e.status}`),
    [
      "patroclus:replay:running",
      "patroclus:replay:done",
      "patroclus:race:done",
      "calchas:verdict:running",
      "calchas:verdict:done",
    ],
  );
  const verdictDone = events.at(-1);
  assert.match(verdictDone?.evidence?.explorerUrl ?? "", /hashscan\.io\/testnet\/transaction\//);
  assert.equal(verdictDone?.evidence?.responses, 6);
});

test("a scan that buys writes one cost line for the target purchase with its scan id", async () => {
  const ctx: RunContext = { emit: async () => {} };
  const scan = {
    id: "sc_cost",
    target: { endpoint: "http://target.test/api/data" },
  } as unknown as Scan;
  const ledger: LedgerEntry[] = [];

  const runner = replayRunner({
    network: "hedera:testnet",
    assets: ["0.0.0"],
    replays: 2,
    fetch: vulnerableTarget(),
    pay: async () => ({ header: "PROOF" }),
    readSettlements: async () => ({ settlements: 1, txIds: ["0.0.1-1700000000-000000001"] }),
    ledger: async (e) => void ledger.push(e),
  });

  await runner(scan, ctx);

  const costs = ledger.filter((e) => e.type === "cost");
  assert.equal(costs.length, 1);
  assert.equal(costs[0]?.scanId, "sc_cost");
  assert.equal(costs[0]?.amount, "10000000");
  assert.equal(costs[0]?.asset, "0.0.0");
  assert.equal(costs[0]?.network, "hedera:testnet");
  assert.equal(costs[0]?.lane, "testnet");
  assert.match(costs[0]?.purpose ?? "", /patroclus/);
  assert.equal(costs[0]?.txId, PURCHASE_TX);
  assert.equal(costs[0]?.explorerUrl, `https://hashscan.io/testnet/transaction/${PURCHASE_TX}`);
});

test("a ledger write failure never fails the scan", async () => {
  const ctx: RunContext = { emit: async () => {} };
  const scan = {
    id: "sc_x",
    target: { endpoint: "http://target.test/api/data" },
  } as unknown as Scan;

  const runner = replayRunner({
    network: "hedera:testnet",
    assets: ["0.0.0"],
    replays: 1,
    fetch: vulnerableTarget(),
    pay: async () => ({ header: "PROOF" }),
    readSettlements: async () => ({ settlements: 1, txIds: ["0.0.1-1700000000-000000001"] }),
    ledger: async () => {
      throw new Error("mirror node down");
    },
  });

  const result = await runner(scan, ctx);
  assert.equal(result.verdict, "fail");
});
