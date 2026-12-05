import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerEntry } from "@sinon/shared";
import { decodeEntry, encodeEntry } from "./ledger.ts";
import { readLedger } from "./mirror.ts";

const entry: LedgerEntry = {
  v: 1,
  type: "revenue",
  lane: "testnet",
  network: "hedera:testnet",
  asset: "0.0.429274",
  amount: "250000",
  purpose: "scan:quick",
  scanId: "sc_0001",
  ts: "2026-12-05T08:00:00.000Z",
};

test("an entry survives encode and decode", () => {
  assert.deepEqual(decodeEntry(encodeEntry(entry)), entry);
});

test("invalid entries are rejected on write", () => {
  assert.throws(() => encodeEntry({ ...entry, amount: "1.5" }));
});

test("entries over one HCS chunk are rejected on write", () => {
  assert.throws(() => encodeEntry({ ...entry, purpose: "x".repeat(1100) }), /limit is 1024/);
});

test("decode returns null for garbage", () => {
  assert.equal(decodeEntry(new TextEncoder().encode("not json")), null);
  assert.equal(decodeEntry(new TextEncoder().encode('{"v":2}')), null);
});

test("readLedger pages through the mirror node and skips invalid messages", async () => {
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  const pages: Record<string, unknown> = {
    "/api/v1/topics/0.0.1/messages?order=desc&limit=100": {
      messages: [
        { sequence_number: 3, consensus_timestamp: "3.0", message: b64(JSON.stringify(entry)) },
        { sequence_number: 2, consensus_timestamp: "2.0", message: b64("garbage") },
      ],
      links: { next: "/api/v1/topics/0.0.1/messages?page=2" },
    },
    "/api/v1/topics/0.0.1/messages?page=2": {
      messages: [
        {
          sequence_number: 1,
          consensus_timestamp: "1.0",
          message: b64(JSON.stringify({ ...entry, type: "cost" })),
        },
      ],
      links: { next: null },
    },
  };
  const fakeFetch = (async (url: string) => {
    const path = url.replace("https://testnet.mirrornode.hedera.com", "");
    return new Response(JSON.stringify(pages[path]), { status: 200 });
  }) as typeof fetch;
  const records = await readLedger({
    network: "hedera:testnet",
    topicId: "0.0.1",
    fetch: fakeFetch,
  });
  assert.deepEqual(
    records.map((r) => [r.sequenceNumber, r.entry.type]),
    [
      [3, "revenue"],
      [1, "cost"],
    ],
  );
});

test("readLedger returns nothing for a topic the mirror node does not know", async () => {
  const fakeFetch = (async () => new Response("{}", { status: 404 })) as typeof fetch;
  assert.deepEqual(
    await readLedger({ network: "hedera:testnet", topicId: "0.0.9", fetch: fakeFetch }),
    [],
  );
});
