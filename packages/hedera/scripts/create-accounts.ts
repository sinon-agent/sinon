// Creates the test accounts Sinon needs and appends their keys to a gitignored env file.
//   HEDERA_NETWORK=hedera:testnet HEDERA_ACCOUNT_ID=0.0.x HEDERA_PRIVATE_KEY=0x... \
//     pnpm --filter @sinon/hedera accounts:create ../../contracts/.env helen achilles_seller ...
import { appendFileSync, chmodSync, existsSync } from "node:fs";
import { createAliasedAccount } from "../src/accounts.ts";
import { createClient } from "../src/client.ts";
import { isHederaNetwork } from "../src/networks.ts";

const [outFile, ...labels] = process.argv.slice(2);
const network = process.env.HEDERA_NETWORK ?? "";
if (!outFile || labels.length === 0)
  throw new Error("usage: create-accounts <out-file> <label...>");
if (!isHederaNetwork(network) || network !== "hedera:testnet") {
  throw new Error("test accounts are created on hedera:testnet only");
}
if (!outFile.includes(".env")) throw new Error("out file must be a gitignored .env file");

const client = createClient({
  network,
  accountId: process.env.HEDERA_ACCOUNT_ID ?? "",
  privateKey: process.env.HEDERA_PRIVATE_KEY ?? "",
});
const fresh = !existsSync(outFile);
for (const label of labels) {
  const account = await createAliasedAccount(client, 5);
  const name = label.toUpperCase();
  appendFileSync(
    outFile,
    `${name}_ACCOUNT_ID=${account.accountId}\n${name}_EVM_ADDRESS=${account.evmAddress}\n${name}_PRIVATE_KEY=${account.privateKey}\n`,
  );
  console.log(`${label}: ${account.accountId} ${account.evmAddress}`);
}
if (fresh) chmodSync(outFile, 0o600);
client.close();
