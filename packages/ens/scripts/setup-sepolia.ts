// One-time ENSv2 setup on Sepolia, resumable: every finished step is saved to
// deployments/sepolia.json and skipped on the next run.
//   OWNER_PRIVATE_KEY=0x... CALCHAS_PRIVATE_KEY=0x... SEPOLIA_RPC_URL=... \
//     pnpm --filter @sinon/ens setup:sepolia
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { encodeResolverSetterScope, RESOLVER_ALL_ROLES } from "@ensdomains/ensjs/utils/v2";
import {
  deploySubregistryWriteParameters,
  deployVerifiableProxyWriteParameters,
} from "@ensdomains/ensjs/wallet/v2";
import {
  type Address,
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  type Hex,
  http,
  parseEventLogs,
  toHex,
  zeroHash,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { ENS_V2 } from "../src/addresses.ts";
import { VERDICT_KEYS } from "../src/verdict.ts";

const A = ENS_V2.sepolia;
const LABEL = "sinonai";
const DURATION = 31_536_000n; // one year
const STATE_FILE = new URL("../deployments/sepolia.json", import.meta.url);

type State = Partial<{
  owner: Address;
  calchas: Address;
  resolverA: Address;
  resolverB: Address;
  userRegistry: Address;
  registeredTx: Hex;
  calchasGrantTx: Hex;
}>;
const state: State = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {};
const save = () => writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);

const owner = privateKeyToAccount(process.env.OWNER_PRIVATE_KEY as Hex);
const calchas = privateKeyToAccount(process.env.CALCHAS_PRIVATE_KEY as Hex);
const transport = http(process.env.SEPOLIA_RPC_URL);
const pub = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account: owner });
state.owner = owner.address;
state.calchas = calchas.address;

const REGISTRAR_ABI = [
  {
    name: "makeCommitment",
    type: "function",
    stateMutability: "pure",
    inputs: [
      { name: "label", type: "string" },
      { name: "owner", type: "address" },
      { name: "secret", type: "bytes32" },
      { name: "subregistry", type: "address" },
      { name: "resolver", type: "address" },
      { name: "duration", type: "uint64" },
      { name: "referrer", type: "bytes32" },
    ],
    outputs: [{ type: "bytes32" }],
  },
  {
    name: "commit",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "commitment", type: "bytes32" }],
    outputs: [],
  },
  {
    name: "getRegisterPrice",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "label", type: "string" },
      { name: "duration", type: "uint64" },
      { name: "paymentToken", type: "address" },
    ],
    outputs: [{ type: "uint256" }, { type: "uint256" }],
  },
  {
    name: "isAvailable",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "label", type: "string" }],
    outputs: [{ type: "bool" }],
  },
  {
    name: "register",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "label", type: "string" },
      { name: "owner", type: "address" },
      { name: "secret", type: "bytes32" },
      { name: "subregistry", type: "address" },
      { name: "resolver", type: "address" },
      { name: "duration", type: "uint64" },
      { name: "paymentToken", type: "address" },
      { name: "referrer", type: "bytes32" },
    ],
    outputs: [{ type: "uint256" }],
  },
] as const;
const ERC20_ABI = [
  {
    name: "approve",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
] as const;
const RESOLVER_ABI = [
  {
    name: "initialize",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "grants",
        type: "tuple[]",
        components: [
          { name: "account", type: "address" },
          { name: "roleBitmap", type: "uint256" },
        ],
      },
      { name: "calls", type: "bytes[]" },
    ],
    outputs: [],
  },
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
  {
    name: "multicall",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "calls", type: "bytes[]" }],
    outputs: [{ type: "bytes[]" }],
  },
] as const;

async function confirm(hash: Hex, what: string) {
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${what} reverted: ${hash}`);
  console.log(`${what}: https://sepolia.etherscan.io/tx/${hash}`);
  return receipt;
}

async function deployResolver(): Promise<Address> {
  const callData = encodeFunctionData({
    abi: RESOLVER_ABI,
    functionName: "initialize",
    args: [[{ account: owner.address, roleBitmap: RESOLVER_ALL_ROLES }], []],
  });
  const params = deployVerifiableProxyWriteParameters(wallet, {
    factoryAddress: A.verifiableFactory,
    implAddress: A.permissionedResolverImpl,
    callData,
    salt: BigInt(toHex(crypto.getRandomValues(new Uint8Array(16)))),
  });
  const receipt = await confirm(await wallet.writeContract(params), "deploy resolver");
  const [log] = parseEventLogs({ abi: params.abi, logs: receipt.logs, eventName: "ProxyDeployed" });
  if (!log) throw new Error("no ProxyDeployed event");
  return (log.args as { proxyAddress: Address }).proxyAddress;
}

if (!state.resolverA) {
  state.resolverA = await deployResolver();
  save();
}
if (!state.resolverB) {
  state.resolverB = await deployResolver();
  save();
}
if (!state.userRegistry) {
  const params = deploySubregistryWriteParameters(wallet, {
    factoryAddress: A.verifiableFactory,
    implAddress: A.userRegistryImpl,
    adminAddress: owner.address,
    salt: BigInt(toHex(crypto.getRandomValues(new Uint8Array(16)))),
  });
  const receipt = await confirm(await wallet.writeContract(params), "deploy user registry");
  const [log] = parseEventLogs({ abi: params.abi, logs: receipt.logs, eventName: "ProxyDeployed" });
  if (!log) throw new Error("no ProxyDeployed event");
  state.userRegistry = (log.args as { proxyAddress: Address }).proxyAddress;
  save();
}

if (!state.registeredTx) {
  const available = await pub.readContract({
    address: A.ethRegistrar,
    abi: REGISTRAR_ABI,
    functionName: "isAvailable",
    args: [LABEL],
  });
  if (!available) throw new Error(`${LABEL}.eth is not available`);
  const secret = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const commitment = await pub.readContract({
    address: A.ethRegistrar,
    abi: REGISTRAR_ABI,
    functionName: "makeCommitment",
    args: [LABEL, owner.address, secret, state.userRegistry, state.resolverA, DURATION, zeroHash],
  });
  await confirm(
    await wallet.writeContract({
      address: A.ethRegistrar,
      abi: REGISTRAR_ABI,
      functionName: "commit",
      args: [commitment],
    }),
    "commit",
  );
  const [base, premium] = await pub.readContract({
    address: A.ethRegistrar,
    abi: REGISTRAR_ABI,
    functionName: "getRegisterPrice",
    args: [LABEL, DURATION, A.usdc],
  });
  console.log(`price: ${base + premium} USDC atomic; waiting 65 s for the commitment to mature`);
  await confirm(
    await wallet.writeContract({
      address: A.usdc,
      abi: ERC20_ABI,
      functionName: "approve",
      args: [A.ethRegistrar, base + premium],
    }),
    "approve USDC",
  );
  await new Promise((r) => setTimeout(r, 65_000));
  state.registeredTx = await wallet.writeContract({
    address: A.ethRegistrar,
    abi: REGISTRAR_ABI,
    functionName: "register",
    args: [
      LABEL,
      owner.address,
      secret,
      state.userRegistry,
      state.resolverA,
      DURATION,
      A.usdc,
      zeroHash,
    ],
  });
  await confirm(state.registeredTx, "register sinonai.eth");
  save();
}

if (!state.calchasGrantTx) {
  // Per-key setter roles: Calchas can write sinon:* text records on resolver B and nothing else.
  const calls = VERDICT_KEYS.map((key) =>
    encodeFunctionData({
      abi: RESOLVER_ABI,
      functionName: "grantSetterRoles",
      args: [encodeResolverSetterScope({ kind: "text", key }), calchas.address],
    }),
  );
  state.calchasGrantTx = await wallet.writeContract({
    address: state.resolverB,
    abi: RESOLVER_ABI,
    functionName: "multicall",
    args: [calls],
  });
  await confirm(state.calchasGrantTx, "grant Calchas sinon:* setter roles");
  save();
}

console.log(JSON.stringify(state, null, 2));
