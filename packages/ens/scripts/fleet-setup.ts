// Creates the fleet subtree under sinonai.eth on Resolver B, writes each member's records, seeds
// two Odysseus variants, and delegates to Calchas: registrar on the user registry (to regrow) and
// setter roles for sinon:parent / sinon:score (sinon:status is already its key). Idempotent.
//   OWNER_PRIVATE_KEY=0x... CALCHAS_ADDRESS=0x... SEPOLIA_RPC_URL=... pnpm --filter @sinon/ens fleet:setup
import { readFileSync } from "node:fs";
import { encodeResolverSetterScope, registryRoles } from "@ensdomains/ensjs/utils/v2";
import { type Address, createWalletClient, encodeFunctionData, type Hex, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { PARENT_NAME } from "../src/addresses.ts";
import { FLEET } from "../src/fleet.ts";
import { recordCalls } from "../src/identity.ts";
import { ensPublicClient } from "../src/read.ts";
import { createSubname, multicall, subnameExists, USER_REGISTRY_ABI } from "../src/registry.ts";

const state = JSON.parse(
  readFileSync(new URL("../deployments/sepolia.json", import.meta.url), "utf8"),
) as {
  resolverB: Address;
  userRegistry: Address;
  calchas: Address;
};
const owner = privateKeyToAccount(process.env.OWNER_PRIVATE_KEY as Hex);
const calchas = (process.env.CALCHAS_ADDRESS as Address) ?? state.calchas;
const rpc = process.env.SEPOLIA_RPC_URL;
const pub = ensPublicClient(sepolia, rpc);
const wallet = createWalletClient({ chain: sepolia, transport: http(rpc), account: owner });
const tx = (hash: Hex, what: string) =>
  console.log(`${what}: https://sepolia.etherscan.io/tx/${hash}`);

const SEED_VARIANTS = ["odysseus-v1", "odysseus-v2"];
const labels = [...FLEET.map((m) => m.label), ...SEED_VARIANTS];
for (const label of labels) {
  if (await subnameExists(pub, state.userRegistry, label)) continue;
  tx(
    await createSubname(wallet, pub, {
      registry: state.userRegistry,
      label,
      owner: owner.address,
      resolver: state.resolverB,
    }),
    `create ${label}.${PARENT_NAME}`,
  );
}

const calls = [
  ...FLEET.flatMap((m) =>
    recordCalls(`${m.label}.${PARENT_NAME}`, {
      texts: { description: m.role, "sinon:kind": m.kind, "sinon:fleet": PARENT_NAME },
    }),
  ),
  ...SEED_VARIANTS.flatMap((label) =>
    recordCalls(`${label}.${PARENT_NAME}`, {
      texts: {
        description: "Odysseus payload variant",
        "sinon:kind": "variant",
        "sinon:parent": `odysseus.${PARENT_NAME}`,
        "sinon:status": "active",
        "sinon:score": "0/0",
      },
    }),
  ),
  ...["sinon:parent", "sinon:score"].map((key) =>
    encodeFunctionData({
      abi: [
        {
          name: "grantSetterRoles",
          type: "function",
          stateMutability: "nonpayable",
          inputs: [
            { name: "setter", type: "bytes" },
            { name: "account", type: "address" },
          ],
          outputs: [{ type: "bool" }],
        },
      ] as const,
      functionName: "grantSetterRoles",
      args: [encodeResolverSetterScope({ kind: "text", key }), calchas],
    }),
  ),
];
tx(await multicall(wallet, pub, state.resolverB, calls), "fleet records + Calchas setter roles");

const hasRegistrar = await pub.readContract({
  address: state.userRegistry,
  abi: USER_REGISTRY_ABI,
  functionName: "hasRootRoles",
  args: [registryRoles.ROLE_REGISTRAR, calchas],
});
if (!hasRegistrar) {
  const hash = await wallet.writeContract({
    address: state.userRegistry,
    abi: USER_REGISTRY_ABI,
    functionName: "grantRootRoles",
    args: [registryRoles.ROLE_REGISTRAR, calchas],
  });
  await pub.waitForTransactionReceipt({ hash });
  tx(hash, "grant Calchas registrar on *.sinonai.eth");
}
