import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerEntry } from "@sinon/shared";
import { readLedgerSince } from "./mirror.ts";

const entry = (n: number): LedgerEntry => ({
  v: 1,
  type: "revenue",
  lane: "testnet",
  network: "hedera:testnet",
  amount: String(n),
  purpose: "scan:quick",
  ts: "2026-12-05T08:00:00.000Z",
});
const b64 = (s: string) => Buffer.from(s).toString("base64");

/** A fake Mirror Node holding `total` messages, 100 per page, ascending. */
function fakeMirror(total: number, garbageAt = -1) {
  const calls: string[] = [];
  const doFetch = (async (url: string) => {
    calls.push(url);
    const u = new URL(url);
    const seq = u.searchParams.get("sequencenumber") ?? "gte:1";
    assert.match(
      seq,
      /^gte:[1-9]\d*$/,
      "the Mirror Node rejects gt:0, so only gte:N (N >= 1) is sent",
    );
    const from = Number(u.searchParams.get("cursor") ?? seq.slice(4));
    const to = Math.min(total, from + 99);
    const messages = [];
    for (let s = from; s <= to; s++) {
      messages.push({
        sequence_number: s,
        consensus_timestamp: `${s}.0`,
        message: s === garbageAt ? b64("not json") : b64(JSON.stringify(entry(s))),
      });
    }
    const next =
      to < total
        ? `/api/v1/topics/0.0.1/messages?order=asc&limit=100&sequencenumber=${seq}&cursor=${to + 1}`
        : null;
    return new Response(JSON.stringify({ messages, links: { next } }), { status: 200 });
  }) as typeof fetch;
  return { doFetch, calls };
}

test("reads every message past 1000 across pages, oldest first", async () => {
  const { doFetch } = fakeMirror(1250);
  const { records, lastSequence } = await readLedgerSince({
    network: "hedera:testnet",
    topicId: "0.0.1",
    afterSequence: 0,
    fetch: doFetch,
  });
  assert.equal(records.length, 1250);
  assert.equal(records[0]?.sequenceNumber, 1);
  assert.equal(lastSequence, 1250);
  assert.equal(
    records.reduce((s, r) => s + Number(r.entry.amount), 0),
    (1250 * 1251) / 2,
  );
});

test("only fetches what is new after the last sequence", async () => {
  const { doFetch, calls } = fakeMirror(1250);
  const { records, lastSequence } = await readLedgerSince({
    network: "hedera:testnet",
    topicId: "0.0.1",
    afterSequence: 1200,
    fetch: doFetch,
  });
  assert.equal(records.length, 50);
  assert.equal(records[0]?.sequenceNumber, 1201);
  assert.equal(lastSequence, 1250);
  assert.equal(calls.length, 1);
});

test("an invalid message is skipped but not re-read next time", async () => {
  const { doFetch } = fakeMirror(10, 10);
  const { records, lastSequence } = await readLedgerSince({
    network: "hedera:testnet",
    topicId: "0.0.1",
    afterSequence: 0,
    fetch: doFetch,
  });
  assert.equal(records.length, 9);
  assert.equal(lastSequence, 10);
});
