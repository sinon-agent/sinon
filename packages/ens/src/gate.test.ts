import assert from "node:assert/strict";
import { test } from "node:test";
import { evmAddressOf, gateStatusCode, longZeroAddress } from "./gate.ts";

test("statuses map to the registry enum; expired is never written", () => {
  assert.equal(gateStatusCode("pass"), 1);
  assert.equal(gateStatusCode("fail"), 2);
  assert.equal(gateStatusCode("inconclusive"), 3);
  assert.throws(() => gateStatusCode("expired"));
});

test("long-zero addresses come from the account number", () => {
  assert.equal(longZeroAddress("0.0.429274"), "0x0000000000000000000000000000000000068cda");
  assert.throws(() => longZeroAddress("1.2.3"));
});

test("an aliased account resolves to its alias, others to long-zero, EVM addresses pass through", async () => {
  const fake = (alias: string | null) =>
    (async () =>
      new Response(JSON.stringify({ evm_address: alias }), { status: 200 })) as typeof fetch;
  assert.equal(
    await evmAddressOf(
      "0.0.11740245",
      "https://m",
      fake("0xCA5F37B0957520461A59C3D54B615CF9DE7ADDAE"),
    ),
    "0xca5f37b0957520461a59c3d54b615cf9de7addae",
  );
  assert.equal(
    await evmAddressOf("0.0.429274", "https://m", fake(null)),
    "0x0000000000000000000000000000000000068cda",
  );
  assert.equal(
    await evmAddressOf("0x9C34D9419D7C34D822B58B29ADE7499C0F121B01", "https://m", fake(null)),
    "0x9c34d9419d7c34d822b58b29ade7499c0f121b01",
  );
});
