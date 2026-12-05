import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeAbiParameters, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  agentRegistrationKey,
  encodeAccounts,
  erc7930,
  paymentPreference,
  signAccountProof,
  verifyAccountProof,
} from "./identity.ts";

test("ERC-7930 matches the ENSIP-31 examples", () => {
  assert.equal(
    erc7930(1, "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"),
    "0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
  );
  assert.equal(
    erc7930(8453, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"),
    "0x0001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  );
});

test("Hedera USDC as eip155:296 and the Sepolia ERC-8004 registry", () => {
  assert.equal(
    paymentPreference([{ chainId: 296, asset: "0x0000000000000000000000000000000000068cda" }]),
    "0x00010000020128140000000000000000000000000000000000068cda",
  );
  assert.equal(
    agentRegistrationKey(11155111, "0x8004A818BFB912233c491871b3d84c89A494BD9e", 11672n),
    "agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][11672]",
  );
});

test("accounts listing is one 32-byte word per address", () => {
  const a = "0x6f7d16e9f4FBF962dc0035332626Fa25733139E2";
  assert.equal(encodeAccounts([a, a]).length, 2 + 2 * 32 * 2);
});

test("an ENSIP-28 proof verifies only for its own context", async () => {
  const signer = privateKeyToAccount(generatePrivateKey());
  const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 86_400 * 30);
  const ctx = { name: "sinonai.eth", recordsChainId: 11155111, accountChainId: 296 };
  const proof = await signAccountProof(signer, { ...ctx, expiresAt });
  assert.equal(proof.key, `accounts[296][${signer.address.toLowerCase()}]`);
  const [exp, sig] = decodeAbiParameters(
    [{ type: "uint256" }, { type: "bytes" }],
    proof.value as Hex,
  );
  assert.equal(await verifyAccountProof({ ...ctx, account: signer.address }, exp, sig), true);
  assert.equal(
    await verifyAccountProof({ ...ctx, accountChainId: 1, account: signer.address }, exp, sig),
    false,
  );
  assert.equal(
    await verifyAccountProof({ ...ctx, name: "other.eth", account: signer.address }, exp, sig),
    false,
  );
  assert.equal(await verifyAccountProof({ ...ctx, account: signer.address }, exp, sig, exp), false);
});
