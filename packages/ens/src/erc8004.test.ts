import assert from "node:assert/strict";
import { test } from "node:test";
import { fromDataUri, sinonRegistrationFile, toDataUri } from "./erc8004.ts";

const file = sinonRegistrationFile({
  agentId: 7n,
  chainId: 11155111,
  ensName: "sinonai.eth",
  mcpEndpoint: "https://mcp.sinonai.xyz",
  webEndpoint: "https://sinonai.xyz",
  hederaAccount: "0.0.11740197",
  evmAddress: "0x6f7d16e9f4FBF962dc0035332626Fa25733139E2",
});

test("the registration file names its own on-chain registration", () => {
  assert.equal(file.type, "https://eips.ethereum.org/EIPS/eip-8004#registration-v1");
  assert.deepEqual(file.registrations, [
    { agentId: 7, agentRegistry: "eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e" },
  ]);
  assert.ok(file.services.some((s) => s.name === "ENS" && s.endpoint === "sinonai.eth"));
});

test("data URIs round-trip", () => {
  assert.deepEqual(fromDataUri(toDataUri(file)), file);
});

test("unknown chains are refused", () => {
  assert.throws(() =>
    sinonRegistrationFile({
      agentId: 1n,
      chainId: 999,
      ensName: "x",
      mcpEndpoint: "x",
      webEndpoint: "x",
      hederaAccount: "0.0.1",
      evmAddress: "0x0000000000000000000000000000000000000000",
    }),
  );
});
