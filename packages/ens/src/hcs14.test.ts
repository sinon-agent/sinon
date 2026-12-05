import assert from "node:assert/strict";
import { test } from "node:test";
import { base58, createAid, sinonAgentData } from "./hcs14.ts";

// Expected values produced by @hashgraphonline/standards-sdk 0.1.192 `createUaid` on 5 Dec 2026.
test("matches the HOL SDK for the spec's MCP example", () => {
  assert.equal(
    createAid({
      registry: "anthropic",
      name: "Filesystem Tools",
      version: "1.0.0",
      protocol: "mcp",
      nativeId: "mcp-filesystem",
      skills: [20, 21, 23],
    }),
    "uaid:aid:9ZsaBTuCA5XHsxs497Uso3Vgd1nXqBJSbHfogNnF6yCcQTfoxUn4creSJXfwQiw7n6;uid=0;registry=anthropic;nativeId=mcp-filesystem",
  );
});

test("matches the HOL SDK for Sinon", () => {
  assert.equal(
    createAid(sinonAgentData(11155111, "0x6f7d16e9f4FBF962dc0035332626Fa25733139E2")),
    "uaid:aid:8WwiYBjSAgdXgYEHraqj8Ebh6je5TdHKE7WdkNsrmXJTstPhRmn8HXEfWhX2myqa9J;uid=0;registry=erc-8004;nativeId=eip155:11155111:0x6f7d16e9f4FBF962dc0035332626Fa25733139E2",
  );
});

test("skill order and case do not change the id", () => {
  const a = sinonAgentData(1, "0xabc");
  assert.equal(createAid(a), createAid({ ...a, skills: [...a.skills].reverse(), protocol: "MCP" }));
});

test("base58 keeps leading zero bytes", () => {
  assert.equal(base58(new Uint8Array([0, 0, 1])), "112");
});
