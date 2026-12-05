// Prune and regrow Odysseus variants from Calchas scores, signed by Calchas (no owner key).
// Scores come from the backend (D7); until then a JSON file with VariantScore[] is passed in.
//   CALCHAS_PRIVATE_KEY=0x... OWNER_ADDRESS=0x... SEPOLIA_RPC_URL=... \
//     pnpm --filter @sinon/ens fleet:evolve scores.json
import { readFileSync } from "node:fs";
import { type Address, createWalletClient, type Hex, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { PARENT_NAME } from "../src/addresses.ts";
import { type EvolutionPolicy, evolve, type VariantScore } from "../src/fleet.ts";
import { recordCalls } from "../src/identity.ts";
import { ensPublicClient } from "../src/read.ts";
import { createSubname, multicall } from "../src/registry.ts";

const scoresFile = process.argv[2];
if (!scoresFile) throw new Error("usage: fleet-evolve <scores.json>");
const scores = JSON.parse(readFileSync(scoresFile, "utf8")) as VariantScore[];
const state = JSON.parse(
  readFileSync(new URL("../deployments/sepolia.json", import.meta.url), "utf8"),
) as {
  resolverB: Address;
  userRegistry: Address;
  owner: Address;
};
// Ratios, not money: retire under 20% proven success after 5 attempts, regrow at 60%, keep at least 2.
const policy: EvolutionPolicy = {
  minAttempts: 5,
  pruneBelow: 0.2,
  regrowAtOrAbove: 0.6,
  minActive: 2,
};

const calchas = privateKeyToAccount(process.env.CALCHAS_PRIVATE_KEY as Hex);
const teamOwner = (process.env.OWNER_ADDRESS as Address) ?? state.owner;
const rpc = process.env.SEPOLIA_RPC_URL;
const pub = ensPublicClient(sepolia, rpc);
const wallet = createWalletClient({ chain: sepolia, transport: http(rpc), account: calchas });

const actions = evolve(scores, policy);
console.log(JSON.stringify(actions));
const calls: Hex[] = [];
for (const s of scores) {
  calls.push(
    ...recordCalls(`${s.label}.${PARENT_NAME}`, {
      texts: { "sinon:score": `${s.successes}/${s.attempts}` },
    }),
  );
}
for (const a of actions) {
  if (a.type === "retire") {
    calls.push(
      ...recordCalls(`${a.label}.${PARENT_NAME}`, { texts: { "sinon:status": "retired" } }),
    );
  } else {
    // The team keeps ownership of every regrown name; Calchas only holds the registrar role.
    const hash = await createSubname(wallet, pub, {
      registry: state.userRegistry,
      label: a.child,
      owner: teamOwner,
      resolver: state.resolverB,
    });
    console.log(`regrow ${a.child} from ${a.parent}: https://sepolia.etherscan.io/tx/${hash}`);
    calls.push(
      ...recordCalls(`${a.child}.${PARENT_NAME}`, {
        texts: {
          "sinon:status": "active",
          "sinon:parent": `${a.parent}.${PARENT_NAME}`,
          "sinon:score": "0/0",
        },
      }),
    );
  }
}
const hash = await multicall(wallet, pub, state.resolverB, calls);
console.log(`scores and statuses: https://sepolia.etherscan.io/tx/${hash}`);
