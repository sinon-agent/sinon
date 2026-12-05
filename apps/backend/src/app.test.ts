import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerRecord, readLedger, readLedgerSince } from "@sinon/hedera";
import type { LedgerEntry } from "@sinon/shared";
import { createApp } from "./app.ts";

test("GET /health answers ok", async () => {
  const res = await createApp({ network: "hedera:testnet" }).request("/health");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test("GET /v1/ledger is 503 until a topic is configured", async () => {
  const res = await createApp({ network: "hedera:testnet" }).request("/v1/ledger");
  assert.equal(res.status, 503);
});

test("GET /v1/ledger returns the records read from the topic", async () => {
  const fake = (async ({ topicId, limit }) => {
    assert.equal(topicId, "0.0.42");
    assert.equal(limit, 10);
    return [];
  }) as typeof readLedger;
  const app = createApp({ network: "hedera:testnet", ledgerTopicId: "0.0.42", readLedger: fake });
  const res = await app.request("/v1/ledger?limit=10");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { network: "hedera:testnet", topicId: "0.0.42", records: [] });
});

/**
 * A fake Mirror Node reader over a growing topic: `topic.total` ascending revenue messages, each
 * 1000 atomic units of USDC for its own scan. `calls` records the `afterSequence` of every read.
 */
function fakeSince(topic: { total: number }) {
  const calls: number[] = [];
  const record = (n: number): LedgerRecord => ({
    sequenceNumber: n,
    consensusTimestamp: `${n}.0`,
    entry: {
      v: 1,
      type: "revenue",
      lane: "testnet",
      network: "hedera:testnet",
      asset: "0.0.429274",
      amount: "1000",
      scanId: `s${n}`,
      purpose: "scan:quick",
      ts: "2026-12-05T00:00:00.000Z",
    } as LedgerEntry,
  });
  const read = (async ({ afterSequence }) => {
    calls.push(afterSequence);
    const records: LedgerRecord[] = [];
    for (let n = afterSequence + 1; n <= topic.total; n++) records.push(record(n));
    return { records, lastSequence: Math.max(afterSequence, topic.total) };
  }) as typeof readLedgerSince;
  return { read, calls };
}

test("GET /v1/ledger/summary sums the whole ledger past one page", async () => {
  const { read, calls } = fakeSince({ total: 1250 });
  const app = createApp({
    network: "hedera:testnet",
    ledgerTopicId: "0.0.42",
    readLedgerSince: read,
  });

  const res = await app.request("/v1/ledger/summary");
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    lanes: { lane: string; scans: number; byAsset: { asset: string; revenue: string }[] }[];
  };
  const testnet = body.lanes.find((l) => l.lane === "testnet");
  assert.equal(testnet?.scans, 1250, "every scan past 1000 is counted");
  assert.equal(testnet?.byAsset[0]?.revenue, String(1250 * 1000), "every revenue line is summed");
  assert.deepEqual(calls, [0], "the first request rebuilds from sequence 0");
});

test("GET /v1/ledger/summary adds only messages past the last sequence on later requests", async () => {
  const topic = { total: 3 };
  const { read, calls } = fakeSince(topic);
  const app = createApp({
    network: "hedera:testnet",
    ledgerTopicId: "0.0.42",
    readLedgerSince: read,
  });

  await app.request("/v1/ledger/summary");
  topic.total = 5; // two new lines land on the topic
  const res = await app.request("/v1/ledger/summary");
  const body = (await res.json()) as {
    lanes: { lane: string; byAsset: { revenue: string }[] }[];
  };
  const testnet = body.lanes.find((l) => l.lane === "testnet");
  assert.equal(
    testnet?.byAsset[0]?.revenue,
    String(5 * 1000),
    "the new lines are added to the total",
  );
  assert.deepEqual(calls, [0, 3], "the second request only asks for messages after sequence 3");
});
