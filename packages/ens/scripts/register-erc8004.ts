// Registers Sinon in the ERC-8004 Identity Registry on Sepolia (once), then points its agentURI
// at a base64 data URI holding the registration file. The agent key owns the identity.
//   AGENT_PRIVATE_KEY=0x... SEPOLIA_RPC_URL=... HEDERA_ACCOUNT_ID=0.0.x pnpm --filter @sinon/ens erc8004:register
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, type Hex, http, parseEventLogs } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import {
  ERC8004_ABI,
  ERC8004_IDENTITY_REGISTRY,
  fromDataUri,
  sinonRegistrationFile,
  toDataUri,
} from "../src/erc8004.ts";
import { createAid, sinonAgentData } from "../src/hcs14.ts";

const STATE_FILE = new URL("../deployments/sepolia.json", import.meta.url);
const state = JSON.parse(readFileSync(STATE_FILE, "utf8")) as Record<string, unknown>;
const registry = ERC8004_IDENTITY_REGISTRY[sepolia.id] as Hex;
const account = privateKeyToAccount(process.env.AGENT_PRIVATE_KEY as Hex);
const transport = http(process.env.SEPOLIA_RPC_URL);
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account });

let agentId = state.erc8004AgentId ? BigInt(state.erc8004AgentId as string) : undefined;
if (agentId === undefined) {
  const hash = await wallet.writeContract({
    address: registry,
    abi: ERC8004_ABI,
    functionName: "register",
  });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  const [log] = parseEventLogs({ abi: ERC8004_ABI, logs: receipt.logs, eventName: "Registered" });
  if (!log) throw new Error(`no Registered event in ${hash}`);
  agentId = log.args.agentId;
  state.erc8004AgentId = agentId.toString();
  state.erc8004RegisterTx = hash;
  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
  console.log(`registered agent ${agentId}: https://sepolia.etherscan.io/tx/${hash}`);
}

const uaid = createAid(sinonAgentData(sepolia.id, account.address));
state.hcs14Uaid = uaid;
writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
const file = sinonRegistrationFile({
  uaid,
  agentId,
  chainId: sepolia.id,
  ensName: "sinonai.eth",
  mcpEndpoint: "https://mcp.sinonai.xyz",
  webEndpoint: "https://sinonai.xyz",
  hederaAccount: process.env.HEDERA_ACCOUNT_ID ?? "",
  evmAddress: account.address,
});
const hash = await wallet.writeContract({
  address: registry,
  abi: ERC8004_ABI,
  functionName: "setAgentURI",
  args: [agentId, toDataUri(file)],
});
const receipt = await pub.waitForTransactionReceipt({ hash });
if (receipt.status !== "success") throw new Error(`setAgentURI reverted: ${hash}`);
console.log(`agentURI set: https://sepolia.etherscan.io/tx/${hash}`);

const onchain = fromDataUri(
  await pub.readContract({
    address: registry,
    abi: ERC8004_ABI,
    functionName: "tokenURI",
    args: [agentId],
  }),
);
const owner = await pub.readContract({
  address: registry,
  abi: ERC8004_ABI,
  functionName: "ownerOf",
  args: [agentId],
});
console.log(
  JSON.stringify({
    agentId: agentId.toString(),
    owner,
    registrations: (onchain as typeof file).registrations,
  }),
);
