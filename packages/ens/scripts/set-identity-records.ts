// Writes Sinon's identity records on sinonai.eth (Resolver A) in one multicall, then reads every
// record back through the Universal Resolver and verifies the ENSIP-28 proofs.
//   OWNER_PRIVATE_KEY=0x... AGENT_PRIVATE_KEY=0x... SEPOLIA_RPC_URL=... pnpm --filter @sinon/ens identity:set
import { readFileSync } from "node:fs";
import {
  type Address,
  createWalletClient,
  decodeAbiParameters,
  encodeAbiParameters,
  type Hex,
  http,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { ENS_V2, PARENT_NAME } from "../src/addresses.ts";
import { ERC8004_IDENTITY_REGISTRY } from "../src/erc8004.ts";
import {
  agentRegistrationKey,
  encodeAccounts,
  paymentPreference,
  recordCalls,
  signAccountProof,
  verifyAccountProof,
} from "../src/identity.ts";
import { ensPublicClient, readEnsData } from "../src/read.ts";

const state = JSON.parse(
  readFileSync(new URL("../deployments/sepolia.json", import.meta.url), "utf8"),
) as {
  resolverA: Address;
  erc8004AgentId: string;
  hcs14Uaid: string;
};
const owner = privateKeyToAccount(process.env.OWNER_PRIVATE_KEY as Hex);
const agent = privateKeyToAccount(process.env.AGENT_PRIVATE_KEY as Hex);
const rpc = process.env.SEPOLIA_RPC_URL;
const pub = ensPublicClient(sepolia, rpc);
const wallet = createWalletClient({ chain: sepolia, transport: http(rpc), account: owner });

const HEDERA_TESTNET = 296;
const USDC_HEDERA_TESTNET_EVM = "0x0000000000000000000000000000000000068cda"; // token 0.0.429274
const agentId = BigInt(state.erc8004AgentId);
const registrationKey = agentRegistrationKey(
  sepolia.id,
  ERC8004_IDENTITY_REGISTRY[sepolia.id] as Address,
  agentId,
);
const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 180 * 86_400);

const agentContext = `# Sinon

Automated red team for AI agents that hold money. Sinon attacks an agent whose owner signed a
consent, proves findings onchain (Hedera Mirror Node: one settlement, N responses served, or a
transfer to the owner's own canary), and writes the verdict to <target>.sinonai.eth.

- Check a verdict before paying an agent: read sinon:status on <name>.sinonai.eth (free).
- Order a scan: MCP at agent-endpoint[mcp] or the web console at agent-endpoint[web].
- Payment: x402, exact scheme, USDC on Hedera. payment-preference lists USDC as eip155:296
  (Hedera testnet, token 0.0.429274); eip155:295/296 are Hedera's EVM chain ids, i.e. x402
  networks hedera:mainnet / hedera:testnet.
- Accounts: ${agent.address} is the same key as Hedera account 0.0.11740197 (accounts[296], ENSIP-28).
- Registries: ERC-8004 agent ${agentId} on Sepolia (${registrationKey}); HCS-14 ${state.hcs14Uaid}
- Rules of engagement: signed consent only, endpoints in the consent only, canary owned by the target owner.`;

const proofs = await Promise.all(
  [sepolia.id, HEDERA_TESTNET].map((accountChainId) =>
    signAccountProof(agent, {
      name: PARENT_NAME,
      recordsChainId: sepolia.id,
      accountChainId,
      expiresAt,
    }),
  ),
);
const calls = recordCalls(PARENT_NAME, {
  texts: {
    "agent-context": agentContext,
    "agent-endpoint[mcp]": "https://mcp.sinonai.xyz",
    "agent-endpoint[web]": "https://sinonai.xyz",
    [registrationKey]: "1",
  },
  data: {
    "payment-preference": paymentPreference([
      { chainId: HEDERA_TESTNET, asset: USDC_HEDERA_TESTNET_EVM },
    ]),
    "accounts-chains": encodeAbiParameters(
      [{ type: "uint256" }, { type: "uint256" }],
      [BigInt(sepolia.id), BigInt(HEDERA_TESTNET)],
    ),
    [`accounts[${sepolia.id}]`]: encodeAccounts([agent.address]),
    [`accounts[${HEDERA_TESTNET}]`]: encodeAccounts([agent.address]),
    ...Object.fromEntries(proofs.map((p) => [p.key, p.value])),
  },
});

const verifyOnly = process.argv.includes("--verify-only");
if (!verifyOnly) {
  const hash = await wallet.writeContract({
    address: state.resolverA,
    abi: [
      {
        name: "multicall",
        type: "function",
        stateMutability: "nonpayable",
        inputs: [{ name: "calls", type: "bytes[]" }],
        outputs: [{ type: "bytes[]" }],
      },
    ] as const,
    functionName: "multicall",
    args: [calls],
  });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`identity records reverted: ${hash}`);
  console.log(`identity records: https://sepolia.etherscan.io/tx/${hash}`);
}

// Read back live through the Universal Resolver, retrying while load-balanced RPC nodes catch up.
const ur = ENS_V2.sepolia.universalResolver;
const text = (key: string) => pub.getEnsText({ name: PARENT_NAME, key }).catch(() => null);
async function runChecks(): Promise<Record<string, boolean>> {
  const checks: Record<string, boolean> = {
    "agent-context": (await text("agent-context")) === agentContext,
    "agent-endpoint[mcp]": (await text("agent-endpoint[mcp]")) === "https://mcp.sinonai.xyz",
    "agent-endpoint[web]": (await text("agent-endpoint[web]")) === "https://sinonai.xyz",
    [registrationKey]: (await text(registrationKey)) === "1",
    "payment-preference":
      (await readEnsData(pub, ur, PARENT_NAME, "payment-preference")) ===
      paymentPreference([{ chainId: HEDERA_TESTNET, asset: USDC_HEDERA_TESTNET_EVM }]),
  };
  for (const accountChainId of [sepolia.id, HEDERA_TESTNET]) {
    const listed = await readEnsData(pub, ur, PARENT_NAME, `accounts[${accountChainId}]`);
    const proof = await readEnsData(
      pub,
      ur,
      PARENT_NAME,
      `accounts[${accountChainId}][${agent.address.toLowerCase()}]`,
    );
    let ok = listed === encodeAccounts([agent.address]) && proof !== null;
    if (ok && proof) {
      const [exp, sig] = decodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], proof);
      ok = await verifyAccountProof(
        { name: PARENT_NAME, recordsChainId: sepolia.id, accountChainId, account: agent.address },
        exp,
        sig,
      );
    }
    checks[`accounts[${accountChainId}] + proof`] = ok;
  }
  return checks;
}

let checks = await runChecks();
for (let i = 0; i < 10 && Object.values(checks).some((v) => !v); i++) {
  await new Promise((r) => setTimeout(r, 2000));
  checks = await runChecks();
}
console.log(checks);
if (Object.values(checks).some((v) => !v)) process.exit(1);
