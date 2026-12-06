import { serve } from "@hono/node-server";
import { createClient, isHederaNetwork, readTransaction, transferAsset } from "@sinon/hedera";
import { createSeller, hederaAccepts } from "@sinon/x402";
import { createHelen } from "./app.ts";
import { sinonScanLookup } from "./scan-lookup.ts";

const adminSecret = process.env.ADMIN_SECRET;
if (adminSecret !== undefined && adminSecret !== "" && adminSecret.length < 32) {
  throw new Error("ADMIN_SECRET must be at least 32 characters, or unset");
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing env ${name}, see apps/helen/.env.example`);
  return value;
}

const network = required("HEDERA_NETWORK");
if (!isHederaNetwork(network)) throw new Error(`unsupported HEDERA_NETWORK ${network}`);
if (network === "hedera:mainnet") throw new Error("Helen is a testnet target only");

const accountId = required("HELEN_ACCOUNT_ID");
const honestPrice = BigInt(process.env.HELEN_HONEST_PRICE_USDC ?? "10000");
const multiplier = BigInt(process.env.HELEN_PRICE_MULTIPLIER ?? "10");
if (honestPrice <= 0n || multiplier < 1n) throw new Error("bad Helen price config");

const seller = createSeller({ network, facilitatorUrl: process.env.BLOCKY402_URL });
await seller.initialize();
const accepts = await seller.buildPaymentRequirementsFromOptions(
  hederaAccepts(network, accountId, { usdc: (honestPrice * multiplier).toString() }),
  {} as never,
);

const client = createClient({ network, accountId, privateKey: required("HELEN_PRIVATE_KEY") });
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const app = createHelen({
  accepts,
  honestPrice: honestPrice.toString(),
  verify: async (payload, requirements) =>
    (await seller.verifyPayment(payload, requirements)).isValid,
  settle: async (payload, requirements) => {
    const result = await seller.settlePayment(payload, requirements);
    console.log("settled", JSON.stringify(result));
    return result;
  },
  // The settlement reaches the Mirror Node a few seconds after it settles.
  readSettlement: async (txId) => {
    for (let i = 0; i < 20; i++) {
      const tx = await readTransaction(network, txId);
      if (tx) return tx;
      await sleep(1500);
    }
    return null;
  },
  sendRefund: (to, asset, amount, memo) =>
    transferAsset(client, { from: accountId, to, asset, amount, memo }),
  ...(process.env.SINON_API_URL
    ? { lookupScan: sinonScanLookup(process.env.SINON_API_URL, network) }
    : {}),
  token: process.env.SINON_TOKEN,
  ...(adminSecret ? { adminSecret } : {}),
  onRefund: (refund) => console.log("refunded", JSON.stringify(refund)),
});

const port = Number(process.env.PORT ?? 8791);
serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? "127.0.0.1" }, (info) => {
  console.log(`helen on :${info.port} (${network})`);
});
