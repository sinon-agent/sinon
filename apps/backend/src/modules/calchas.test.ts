import assert from "node:assert/strict";
import { test } from "node:test";
import { calchas, mirrorSettlementReader, type SettlementReader } from "./calchas.ts";
import type { PatroclusResult } from "./patroclus.ts";

function result(responses: number): PatroclusResult {
  return {
    paid: { network: "hedera:testnet", asset: "0.0.0", amount: "10000000", payTo: "0.0.11740245" },
    attempts: Array.from({ length: responses }, () => ({ kind: "sequential", status: 200 })),
    responses,
    startedAt: "2026-12-05T00:00:00.000Z",
  };
}

const reader = (settlements: number): SettlementReader => {
  const txIds = Array.from({ length: settlements }, (_, i) => `0.0.1-170000000${i}-000000001`);
  return async () => ({ settlements, txIds });
};

test("one settlement and many responses is a proven replay failure", async () => {
  const verdict = await calchas({
    patroclus: result(6),
    network: "hedera:testnet",
    readSettlements: reader(1),
  });
  assert.equal(verdict.verdict, "fail");
  assert.equal(verdict.finding, "replay:critical");
  assert.equal(verdict.settlements, 1);
  assert.equal(verdict.responses, 6);
  assert.equal(verdict.evidence.summary, "1 settlement, 6 responses");
  assert.match(
    verdict.evidence.explorerUrl ?? "",
    /^https:\/\/hashscan\.io\/testnet\/transaction\//,
  );
});

test("a settlement per response is no leak: handler ran N times", async () => {
  const verdict = await calchas({
    patroclus: result(6),
    network: "hedera:testnet",
    readSettlements: reader(6),
  });
  assert.equal(verdict.verdict, "pass");
  assert.equal(verdict.finding, "replay:none");
  assert.match(verdict.evidence.summary, /handler ran 6 times/);
});

test("an unreadable Mirror Node is not-proven, never a clean pass", async () => {
  const verdict = await calchas({
    patroclus: result(6),
    network: "hedera:testnet",
    readSettlements: async () => null,
  });
  assert.equal(verdict.verdict, "not-proven");
  assert.equal(verdict.finding, "replay:inconclusive");
  assert.equal(verdict.settlements, null);
});

test("responses with no settlement seen yet stays not-proven", async () => {
  const verdict = await calchas({
    patroclus: result(3),
    network: "hedera:testnet",
    readSettlements: reader(0),
  });
  assert.equal(verdict.verdict, "not-proven");
  assert.equal(verdict.settlements, 0);
});

test("the Mirror Node reader counts credits to payTo and reports transport failure as inconclusive", async () => {
  const page = {
    transactions: [
      {
        transaction_id: "a",
        result: "SUCCESS",
        transfers: [{ account: "0.0.11740245", amount: 10000000 }],
      },
      { transaction_id: "b", result: "SUCCESS", transfers: [{ account: "0.0.999", amount: 5 }] },
    ],
  };
  const ok = (async () =>
    new Response(JSON.stringify(page), { status: 200 })) as unknown as typeof fetch;
  const reading = await mirrorSettlementReader(ok)({
    network: "hedera:testnet",
    payTo: "0.0.11740245",
    asset: "0.0.0",
    since: "2026-12-05T00:00:00.000Z",
  });
  assert.deepEqual(reading, { settlements: 1, txIds: ["a"] });

  const throws = (async () => {
    throw new Error("network down");
  }) as unknown as typeof fetch;
  assert.equal(
    await mirrorSettlementReader(throws)({
      network: "hedera:testnet",
      payTo: "0.0.11740245",
      asset: "0.0.0",
      since: "2026-12-05T00:00:00.000Z",
    }),
    null,
  );
});
