// Publishes a finished scan report: summary + hash on sinon-reports (HCS), verdict on ENS (Sepolia),
// both signed by Calchas. The backend calls publishScanResult() directly; this script is for runs
// done outside it.
//   CALCHAS_PRIVATE_KEY=0x... HEDERA_ACCOUNT_ID=0.0.x HEDERA_PRIVATE_KEY=0x... REPORTS_TOPIC_ID=0.0.x \
//     SEPOLIA_RPC_URL=... pnpm --filter @sinon/ens report:publish report.json [label]
import { readFileSync } from "node:fs";
import { createClient } from "@sinon/hedera";
import { type Address, createPublicClient, createWalletClient, type Hex, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { HEDERA_GATE, readHederaVerdict } from "../src/gate.ts";
import { labelForEndpoint, publishScanResult, type ScanReport } from "../src/publish.ts";
import { ensPublicClient, readVerdict } from "../src/read.ts";

const [file, labelArg] = process.argv.slice(2);
if (!file) throw new Error("usage: publish-report <report.json> [label]");
const report = JSON.parse(readFileSync(file, "utf8")) as ScanReport;
const state = JSON.parse(
  readFileSync(new URL("../deployments/sepolia.json", import.meta.url), "utf8"),
) as {
  userRegistry: Address;
  resolverB: Address;
  owner: Address;
};
const rpc = process.env.SEPOLIA_RPC_URL;
const pub = ensPublicClient(sepolia, rpc);
const wallet = createWalletClient({
  chain: sepolia,
  transport: http(rpc),
  account: privateKeyToAccount(process.env.CALCHAS_PRIVATE_KEY as Hex),
});
const client = createClient({
  network: "hedera:testnet",
  accountId: process.env.HEDERA_ACCOUNT_ID ?? "",
  privateKey: process.env.HEDERA_PRIVATE_KEY ?? "",
});
const label = labelArg ?? labelForEndpoint(report.target.endpoint);
const gateCfg = HEDERA_GATE["hedera:testnet"];
const gatePub = createPublicClient({ chain: gateCfg.chain, transport: http() });
const gateWallet = createWalletClient({
  chain: gateCfg.chain,
  transport: http(),
  account: privateKeyToAccount(process.env.CALCHAS_PRIVATE_KEY as Hex),
});
const out = await publishScanResult(report, label, {
  wallet,
  pub,
  ens: {
    userRegistry: state.userRegistry,
    verdictResolver: state.resolverB,
    teamOwner: state.owner,
  },
  hcs: { client, network: "hedera:testnet", reportsTopic: process.env.REPORTS_TOPIC_ID ?? "" },
  gate: { network: "hedera:testnet", wallet: gateWallet, pub: gatePub },
});
client.close();
console.log(
  JSON.stringify(
    { ...out, verdictUrl: `https://sepolia.etherscan.io/tx/${out.verdictTx}` },
    null,
    2,
  ),
);

let read = await readVerdict(pub, out.name);
for (let i = 0; i < 10 && read?.reportHash !== out.reportHash; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  read = await readVerdict(pub, out.name);
}
console.log("read back:", JSON.stringify(read));
if (read?.reportHash !== out.reportHash) process.exit(1);
if (out.gateTx && report.target.hederaAccount) {
  const res = await fetch(`${gateCfg.mirror}/api/v1/accounts/${report.target.hederaAccount}`);
  const evm = ((await res.json()) as { evm_address: Address }).evm_address;
  const gate = await readHederaVerdict(gatePub, gateCfg.registry, evm);
  console.log("hedera gate:", JSON.stringify(gate));
  if (gate.reportHash !== out.reportHash) process.exit(1);
}
