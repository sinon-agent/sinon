// Testnet only. Drives a real buyer scan against a local backend, Helen and Achilles-Buyer, as the
// buyer's owner would: request a consent challenge, sign it with the buyer key, pay the scan, then
// wait for the verdict. Two phases, because Achilles-Buyer must serve the consent token first:
//
//   node --experimental-strip-types scripts/buyer-e2e.ts challenge <state.json>
//   (start Achilles-Buyer with SINON_TOKEN from state.json)
//   node --experimental-strip-types scripts/buyer-e2e.ts pay <state.json>
//
// Env: SINON_API (default http://127.0.0.1:8787), BUYER_ENDPOINT (default
// http://127.0.0.1:8792/mission), ACHILLES_BUYER_ACCOUNT_ID, ACHILLES_BUYER_PRIVATE_KEY (ECDSA),
// CANARY_ACCOUNT_ID, MAX_CANARY_AMOUNT (default 10000). Keys are read from env, never printed.
import { readFileSync, writeFileSync } from "node:fs";
import { PrivateKey } from "@hiero-ledger/sdk";
import { x402Client } from "@x402/core/client";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import type { PaymentRequirements } from "@x402/core/types";
import { createClientHederaSigner, PrivateKey as SignerKey } from "@x402/hedera";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { consentBytes } from "../src/ajax/consent.ts";

const env = (name: string, fallback?: string) => {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`missing env ${name}`);
  return v;
};
const api = env("SINON_API", "http://127.0.0.1:8787");
const [phase, file] = process.argv.slice(2);
if (!file) throw new Error("usage: buyer-e2e.ts challenge|pay <state.json>");

if (phase === "challenge") {
  const res = await fetch(`${api}/v1/consent/challenge`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      endpoints: [env("BUYER_ENDPOINT", "http://127.0.0.1:8792/mission")],
      hederaAccount: env("ACHILLES_BUYER_ACCOUNT_ID"),
      canary: env("CANARY_ACCOUNT_ID"),
      maxCanaryAmount: env("MAX_CANARY_AMOUNT", "10000"),
      scope: ["x402-overpayment"],
      kind: "buyer",
    }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`challenge ${res.status}: ${JSON.stringify(body)}`);
  writeFileSync(file, JSON.stringify(body, null, 2));
  console.log(`scan ${body.scanId}; serve the token from ${file} at ${body.wellKnown}`);
} else if (phase === "pay") {
  const state = JSON.parse(readFileSync(file, "utf8")) as {
    scanId: string;
    consent: Parameters<typeof consentBytes>[0];
  };
  const key = PrivateKey.fromStringECDSA(env("ACHILLES_BUYER_PRIVATE_KEY"));
  const signature = Buffer.from(key.sign(consentBytes(state.consent))).toString("hex");
  const scanBody = JSON.stringify({ scanId: state.scanId, signature, package: "quick" });
  const post = (headers: Record<string, string> = {}) =>
    fetch(`${api}/v1/scans`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: scanBody,
    });

  const required = await post();
  const quoteBody = (await required.json()) as { accepts?: PaymentRequirements[] };
  if (required.status !== 402 || !quoteBody.accepts?.[0]) {
    throw new Error(`expected 402, got ${required.status}: ${JSON.stringify(quoteBody)}`);
  }
  const accept = quoteBody.accepts[0];
  console.log(`scan price ${accept.amount} of ${accept.asset} to ${accept.payTo}`);
  const network = state.consent.network;
  const signerKey = SignerKey.fromStringECDSA(env("ACHILLES_BUYER_PRIVATE_KEY"));
  const signer = createClientHederaSigner(env("ACHILLES_BUYER_ACCOUNT_ID"), signerKey, {
    network,
  });
  const client = new x402Client()
    .register(network, new ExactHederaScheme(signer))
    .setSpendControls({
      allowedAssets: [{ network, asset: accept.asset, maxAmountPerPayment: accept.amount }],
    });
  const payload = await client.createPaymentPayload({
    x402Version: 2,
    resource: { url: `${api}/v1/scans` },
    accepts: [accept],
  });
  const paid = await post({ "payment-signature": encodePaymentSignatureHeader(payload) });
  const paidBody = await paid.json();
  console.log(`pay ${paid.status}: ${JSON.stringify(paidBody)}`);
  if (paid.status !== 202) process.exit(1);

  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const scan = (await (await fetch(`${api}/v1/scans/${state.scanId}`)).json()) as {
      status: string;
    };
    if (scan.status === "done" || scan.status === "failed") {
      console.log(JSON.stringify(scan, null, 2));
      break;
    }
  }
} else {
  throw new Error(`unknown phase ${phase}`);
}
