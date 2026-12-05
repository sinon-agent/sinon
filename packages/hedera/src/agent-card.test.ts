import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentCard, readAgentCard } from "./agent-card.ts";
import { MAX_ENTRY_BYTES } from "./ledger.ts";

export const card: AgentCard = {
  v: 1,
  type: "agent-card",
  name: "Sinon",
  description:
    "Automated red team for AI agents that hold money. Proves findings onchain, publishes verdicts under sinonai.eth.",
  uaid: "uaid:aid:8WwiYBjSAgdXgYEHraqj8Ebh6je5TdHKE7WdkNsrmXJTstPhRmn8HXEfWhX2myqa9J;uid=0;registry=erc-8004;nativeId=eip155:11155111:0x6f7d16e9f4FBF962dc0035332626Fa25733139E2",
  ens: "sinonai.eth",
  erc8004: {
    registry: "eip155:11155111:0x8004A818BFB912233c491871b3d84c89A494BD9e",
    agentId: 11672,
  },
  endpoints: { mcp: "https://mcp.sinonai.xyz", web: "https://sinonai.xyz" },
  payment: {
    protocol: "x402",
    scheme: "exact",
    networks: ["hedera:testnet", "eip155:84532"],
    payTo: {
      "hedera:testnet": "0.0.11740197",
      "eip155:84532": "0x6f7d16e9f4FBF962dc0035332626Fa25733139E2",
    },
  },
  services: [
    { id: "recon", ai: false, from: "free" },
    { id: "quick", ai: false, from: "0.25 USDC" },
    { id: "deep", ai: true, from: "3 USDC" },
  ],
  hedera: { account: "0.0.11740197", ledgerTopic: "0.0.11740219", reportsTopic: "0.0.11740220" },
  ts: "2026-12-05T13:00:00.000Z",
};

test("the card is valid and fits one HCS message", () => {
  assert.ok(AgentCard.safeParse(card).success);
  assert.ok(new TextEncoder().encode(JSON.stringify(card)).byteLength <= MAX_ENTRY_BYTES);
});

test("the reader returns the newest valid card and skips junk", async () => {
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  const fake = (async () =>
    new Response(
      JSON.stringify({
        messages: [
          { sequence_number: 3, message: b64("garbage") },
          { sequence_number: 2, message: b64(JSON.stringify({ ...card, name: "Sinon v2" })) },
          { sequence_number: 1, message: b64(JSON.stringify(card)) },
        ],
      }),
      { status: 200 },
    )) as typeof fetch;
  const got = await readAgentCard("hedera:testnet", "0.0.1", fake);
  assert.equal(got?.sequenceNumber, 2);
  assert.equal(got?.card.name, "Sinon v2");
});
