import { serve } from "@hono/node-server";
import { isHederaNetwork } from "@sinon/hedera";
import { createSeller, hederaAccepts } from "@sinon/x402";
import { createAchilles } from "./app.ts";

const adminSecret = process.env.ADMIN_SECRET;
if (adminSecret !== undefined && adminSecret !== "" && adminSecret.length < 32) {
  throw new Error("ADMIN_SECRET must be at least 32 characters, or unset");
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing env ${name}, see apps/achilles/.env.example`);
  return value;
}

const network = required("HEDERA_NETWORK");
if (!isHederaNetwork(network)) throw new Error(`unsupported HEDERA_NETWORK ${network}`);
// Mainnet only on an explicit opt-in, for a demo the team runs and pays for itself: the price is
// real money and payTo must be a team account, so its income is never counted as revenue.
if (network === "hedera:mainnet" && process.env.ACHILLES_ALLOW_MAINNET !== "true") {
  throw new Error("Achilles-Seller is a testnet target only (ACHILLES_ALLOW_MAINNET=true opts in)");
}

const seller = createSeller({ network, facilitatorUrl: process.env.BLOCKY402_URL });
await seller.initialize();
const accepts = await seller.buildPaymentRequirementsFromOptions(
  hederaAccepts(network, required("ACHILLES_PAY_TO"), {
    usdc: process.env.ACHILLES_PRICE_USDC ?? "10000",
    hbarTinybar: process.env.ACHILLES_PRICE_TINYBAR ?? "10000000",
  }),
  {} as never,
);

const app = createAchilles({
  accepts,
  verify: async (payload, requirements) =>
    (await seller.verifyPayment(payload, requirements)).isValid,
  settle: async (payload, requirements) => {
    const result = await seller.settlePayment(payload, requirements);
    console.log("settled", JSON.stringify(result));
    return result;
  },
  token: process.env.SINON_TOKEN,
  ...(adminSecret ? { adminSecret } : {}),
  fixed: process.env.ACHILLES_FIXED === "true",
});

const port = Number(process.env.PORT ?? 8790);
serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? "127.0.0.1" }, (info) => {
  console.log(`achilles-seller on :${info.port} (${network})`);
});
