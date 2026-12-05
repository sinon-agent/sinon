import assert from "node:assert/strict";
import { test } from "node:test";
import { decodePaymentSignatureHeader } from "@x402/core/http";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { evmPayer } from "./evm-payer.ts";

test("signs an exact Base USDC payment for the single accepted option", async () => {
  const key = generatePrivateKey();
  const payer = evmPayer(key);
  assert.equal(payer.address, privateKeyToAccount(key).address);
  const header = await payer.pay({
    x402Version: 2,
    resource: { url: "https://agent402.tools/v1/metered/chat/completions" },
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: "1367",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: "0xaBF4FAbd7c416fB67202E5f9002389Fc75e2a9D0",
        maxTimeoutSeconds: 300,
        extra: { name: "USD Coin", version: "2" },
      },
    ],
  } as never);
  const payload = decodePaymentSignatureHeader(header);
  assert.equal(payload.accepted.amount, "1367");
  assert.equal(payload.accepted.network, "eip155:8453");
});
