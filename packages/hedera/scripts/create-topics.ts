// Creates the three Sinon topics on the network in HEDERA_NETWORK and prints them as env lines.
//   HEDERA_NETWORK=hedera:testnet HEDERA_ACCOUNT_ID=0.0.x HEDERA_PRIVATE_KEY=0x... \
//     pnpm --filter @sinon/hedera topics:create
import { createClient } from "../src/client.ts";
import { createTopic } from "../src/ledger.ts";
import { hashscanTopic, isHederaNetwork } from "../src/networks.ts";

const network = process.env.HEDERA_NETWORK ?? "";
const accountId = process.env.HEDERA_ACCOUNT_ID ?? "";
const privateKey = process.env.HEDERA_PRIVATE_KEY ?? "";
if (!isHederaNetwork(network) || !accountId || !privateKey) {
  throw new Error("set HEDERA_NETWORK, HEDERA_ACCOUNT_ID and HEDERA_PRIVATE_KEY");
}

const client = createClient({ network, accountId, privateKey });
for (const [env, memo] of [
  ["LEDGER_TOPIC_ID", "sinon-ledger"],
  ["REPORTS_TOPIC_ID", "sinon-reports"],
  ["CONSENTS_TOPIC_ID", "sinon-consents"],
] as const) {
  const id = await createTopic(client, memo);
  console.log(`${env}=${id}   # ${hashscanTopic(network, id)}`);
}
client.close();
