import assert from "node:assert/strict";
import { test } from "node:test";
import type { readLedger } from "@sinon/hedera";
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
