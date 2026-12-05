// Creates <label>.sinonai.eth on the verdict resolver (resolver B), owned by the team wallet.
//   OWNER_PRIVATE_KEY=0x... SEPOLIA_RPC_URL=... pnpm --filter @sinon/ens subname:create achilles
import { readFileSync } from "node:fs";
import { registryRoles } from "@ensdomains/ensjs/utils/v2";
import {
  type Address,
  createPublicClient,
  createWalletClient,
  type Hex,
  http,
  zeroAddress,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

const label = process.argv[2];
if (!label) throw new Error("usage: create-subname <label>");
const state = JSON.parse(
  readFileSync(new URL("../deployments/sepolia.json", import.meta.url), "utf8"),
) as { userRegistry: Address; resolverB: Address };

const owner = privateKeyToAccount(process.env.OWNER_PRIVATE_KEY as Hex);
const transport = http(process.env.SEPOLIA_RPC_URL);
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account: owner });

const r = registryRoles;
const roles =
  r.ROLE_SET_RESOLVER |
  r.ROLE_SET_RESOLVER_ADMIN |
  r.ROLE_SET_SUBREGISTRY |
  r.ROLE_SET_SUBREGISTRY_ADMIN |
  r.ROLE_RENEW |
  r.ROLE_RENEW_ADMIN |
  r.ROLE_UNREGISTER |
  r.ROLE_UNREGISTER_ADMIN;
const expiry = BigInt(Math.floor(Date.now() / 1000) + 300 * 86_400);

const hash = await wallet.writeContract({
  address: state.userRegistry,
  abi: [
    {
      name: "register",
      type: "function",
      stateMutability: "nonpayable",
      inputs: [
        { name: "label", type: "string" },
        { name: "owner", type: "address" },
        { name: "registry", type: "address" },
        { name: "resolver", type: "address" },
        { name: "roleBitmap", type: "uint256" },
        { name: "expiry", type: "uint64" },
      ],
      outputs: [{ type: "uint256" }],
    },
  ] as const,
  functionName: "register",
  args: [label, owner.address, zeroAddress, state.resolverB, roles, expiry],
});
const receipt = await pub.waitForTransactionReceipt({ hash });
if (receipt.status !== "success") throw new Error(`subname create reverted: ${hash}`);
console.log(`${label}.sinonai.eth: https://sepolia.etherscan.io/tx/${hash}`);
