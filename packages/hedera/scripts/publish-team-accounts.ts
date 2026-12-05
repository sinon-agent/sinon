// Publishes the list of accounts the team controls to the public registry topic, then reads it
// back from the Mirror Node. Revenue paid by these accounts is tagged team and never counted.
//   HEDERA_NETWORK=hedera:testnet HEDERA_ACCOUNT_ID=0.0.x HEDERA_PRIVATE_KEY=0x... \
//   REGISTRY_TOPIC_ID=0.0.y TEAM_ACCOUNTS=0.0.a,0.0.b pnpm --filter @sinon/hedera team:publish
import { createClient } from "../src/client.ts";
import { isHederaNetwork } from "../src/networks.ts";
import { publishTeamAccounts, readTeamAccounts } from "../src/team.ts";

const network = process.env.HEDERA_NETWORK ?? "";
if (!isHederaNetwork(network)) throw new Error("set HEDERA_NETWORK");
const topicId = process.env.REGISTRY_TOPIC_ID ?? "";
if (!topicId) throw new Error("set REGISTRY_TOPIC_ID");
const account = process.env.HEDERA_ACCOUNT_ID ?? "";
const accounts = [
  ...new Set([account, ...(process.env.TEAM_ACCOUNTS ?? "").split(",")].map((a) => a.trim())),
].filter(Boolean);

const client = createClient({
  network,
  accountId: account,
  privateKey: process.env.HEDERA_PRIVATE_KEY ?? "",
});
const ts = new Date().toISOString();
const written = await publishTeamAccounts(client, network, topicId, {
  v: 1,
  type: "team-accounts",
  network,
  accounts,
  ts,
});
client.close();
console.log(`team list (${accounts.length} accounts): ${written.explorerUrl}`);

let read = await readTeamAccounts(network, topicId);
for (let i = 0; i < 15 && read?.accounts.join() !== accounts.join(); i++) {
  await new Promise((r) => setTimeout(r, 2000));
  read = await readTeamAccounts(network, topicId);
}
const ok = read?.accounts.join() === accounts.join();
console.log(ok ? `read back #${read?.sequenceNumber}` : "not readable yet");
if (!ok) process.exit(1);
