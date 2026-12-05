// Runs every status check once and appends the run to the status topic on HCS (one message).
// Meant for a 5-minute schedule (backend cron or CI). Needs a funded testnet operator.
//   STATUS_TOPIC_ID=0.0.11740987 HEDERA_ACCOUNT_ID=0.0.x HEDERA_PRIVATE_KEY=0x... pnpm --filter @sinon/status check
//   STATUS_TOPIC_ID=new ... creates the topic first and prints its id.
import { createClient, createTopic, submitJson } from "@sinon/hedera";
import { runAll } from "../src/lib/checks.ts";
import type { StatusRun } from "../src/lib/history.ts";

const client = createClient({
  network: "hedera:testnet",
  accountId: process.env.HEDERA_ACCOUNT_ID ?? "",
  privateKey: process.env.HEDERA_PRIVATE_KEY ?? "",
});
let topicId = process.env.STATUS_TOPIC_ID ?? "";
if (topicId === "new") {
  topicId = await createTopic(client, "sinon-status");
  console.log(`STATUS_TOPIC_ID=${topicId}`);
}
if (!topicId) throw new Error("set STATUS_TOPIC_ID (or STATUS_TOPIC_ID=new)");

const run: StatusRun = { v: 1, ts: new Date().toISOString(), results: await runAll() };
const written = await submitJson(client, "hedera:testnet", topicId, run);
console.log(
  JSON.stringify(run.results.map((r) => `${r.id}:${r.ok === null ? "-" : r.ok ? "up" : "down"}`)),
);
console.log(written.explorerUrl);
client.close();
