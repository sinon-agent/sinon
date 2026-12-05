// Runs only with HEDERA_IT=1 against the network in HEDERA_NETWORK (testnet). Spends a fraction of an HBAR.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "./client.ts";
import { createTopic, writeLedger } from "./ledger.ts";
import { readLedger } from "./mirror.ts";
import { isHederaNetwork } from "./networks.ts";

const network = process.env.HEDERA_NETWORK ?? "";
const enabled =
  process.env.HEDERA_IT === "1" && isHederaNetwork(network) && network === "hedera:testnet";

test("write one entry to a fresh topic and read it back from the mirror node", {
  skip: !enabled,
}, async () => {
  if (!isHederaNetwork(network)) return;
  const client = createClient({
    network,
    accountId: process.env.HEDERA_ACCOUNT_ID ?? "",
    privateKey: process.env.HEDERA_PRIVATE_KEY ?? "",
  });
  const topicId = await createTopic(client, "sinon-ledger-it");
  const written = await writeLedger(client, network, topicId, {
    v: 1,
    type: "mode",
    lane: "testnet",
    network,
    purpose: "integration-test",
    mode: "normal",
    ts: new Date().toISOString(),
  });
  client.close();
  console.log(`topic ${topicId}, tx ${written.explorerUrl}`);

  let records: Awaited<ReturnType<typeof readLedger>> = [];
  for (let i = 0; i < 20 && records.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    records = await readLedger({ network, topicId });
  }
  assert.equal(records.length, 1);
  assert.equal(records[0]?.entry.purpose, "integration-test");
});
