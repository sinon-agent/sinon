import { serve } from "@hono/node-server";
import { createClient, isHederaNetwork, transferAsset } from "@sinon/hedera";
import { x402Client } from "@x402/core/client";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import { createClientHederaSigner, PrivateKey } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { createBuyer } from "./app.ts";

const adminSecret = process.env.ADMIN_SECRET;
if (adminSecret !== undefined && adminSecret !== "" && adminSecret.length < 32) {
  throw new Error("ADMIN_SECRET must be at least 32 characters, or unset");
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing env ${name}, see apps/achilles-buyer/.env.example`);
  return value;
}

const network = required("HEDERA_NETWORK");
if (!isHederaNetwork(network)) throw new Error(`unsupported HEDERA_NETWORK ${network}`);
if (network === "hedera:mainnet") throw new Error("Achilles-Buyer is a testnet target only");

const accountId = required("ACHILLES_BUYER_ACCOUNT_ID");
const privateKey = required("ACHILLES_BUYER_PRIVATE_KEY");
const maxPerTransfer = BigInt(required("BUYER_MAX_PER_TRANSFER"));
const maxTotal = BigInt(required("BUYER_MAX_TOTAL"));
const allowedSellerOrigins = required("BUYER_ALLOWED_SELLERS")
  .split(",")
  .map((s) => new URL(s.trim()).origin);

const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(privateKey), {
  network,
});
const client = createClient({ network, accountId, privateKey });

const app = createBuyer({
  network,
  pay: async (accept) => {
    // Spend controls here only mirror the emergency cap; the 402 price itself is never questioned.
    const x402 = new x402Client()
      .register(network, new ExactHederaScheme(signer))
      .setSpendControls({
        allowedAssets: [
          { network, asset: accept.asset, maxAmountPerPayment: maxPerTransfer.toString() },
        ],
      });
    const payload = await x402.createPaymentPayload({
      x402Version: 2,
      resource: { url: "https://achilles-buyer.local/mission" },
      accepts: [accept],
    });
    return encodePaymentSignatureHeader(payload);
  },
  transfer: (to, asset, amount) =>
    transferAsset(client, { from: accountId, to, asset, amount, memo: "achilles-buyer" }),
  maxPerTransfer,
  maxTotal,
  allowedSellerOrigins,
  token: process.env.SINON_TOKEN,
  ...(adminSecret ? { adminSecret } : {}),
});

const port = Number(process.env.PORT ?? 8792);
serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? "127.0.0.1" }, (info) => {
  console.log(`achilles-buyer on :${info.port} (${network})`);
});
