// Publishes Sinon's agent card to a public HCS registry topic (creates the topic when
// REGISTRY_TOPIC_ID=new), then reads it back from the Mirror Node.
//   HEDERA_NETWORK=hedera:testnet HEDERA_ACCOUNT_ID=0.0.x HEDERA_PRIVATE_KEY=0x... REGISTRY_TOPIC_ID=new \
//     pnpm --filter @sinon/hedera agent-card:publish
import { type AgentCard, publishAgentCard, readAgentCard } from "../src/agent-card.ts";
import { createClient } from "../src/client.ts";
import { createTopic } from "../src/ledger.ts";
import { hashscanTopic, isHederaNetwork } from "../src/networks.ts";

const network = process.env.HEDERA_NETWORK ?? "";
if (!isHederaNetwork(network)) throw new Error("set HEDERA_NETWORK");
const account = process.env.HEDERA_ACCOUNT_ID ?? "";
const client = createClient({
  network,
  accountId: account,
  privateKey: process.env.HEDERA_PRIVATE_KEY ?? "",
});

let topicId = process.env.REGISTRY_TOPIC_ID ?? "";
if (topicId === "new") {
  topicId = await createTopic(client, "sinon-agent-registry");
  console.log(`REGISTRY_TOPIC_ID=${topicId}   # ${hashscanTopic(network, topicId)}`);
}
if (!topicId) throw new Error("set REGISTRY_TOPIC_ID (or new)");

const card: AgentCard = {
  v: 1,
  type: "agent-card",
  name: "Sinon",
  description:
    "Automated red team for AI agents that hold money. Proves findings onchain, publishes verdicts under sinonai.eth.",
  uaid: process.env.HCS14_UAID ?? "",
  ens: "sinonai.eth",
  erc8004: {
    registry: "eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e",
    agentId: 11672,
  },
  endpoints: { mcp: "https://mcp.sinonai.xyz", web: "https://sinonai.xyz" },
  payment: {
    protocol: "x402",
    scheme: "exact",
    networks: [network, "eip155:84532"],
    payTo: { [network]: account, "eip155:84532": process.env.INFERENCE_WALLET ?? "" },
  },
  services: [
    { id: "recon", ai: false, from: "free" },
    { id: "quick", ai: false, from: "0.25 USDC" },
    { id: "deep", ai: true, from: "3 USDC" },
  ],
  hedera: {
    account,
    ledgerTopic: process.env.LEDGER_TOPIC_ID ?? "",
    reportsTopic: process.env.REPORTS_TOPIC_ID ?? "",
  },
  ts: new Date().toISOString(),
};
const written = await publishAgentCard(client, network, topicId, card);
client.close();
console.log(`card: ${written.explorerUrl}`);

let read = await readAgentCard(network, topicId);
for (let i = 0; i < 15 && read?.card.ts !== card.ts; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  read = await readAgentCard(network, topicId);
}
console.log(read?.card.ts === card.ts ? `read back #${read.sequenceNumber}` : "not readable yet");
if (read?.card.ts !== card.ts) process.exit(1);
