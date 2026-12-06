import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReconTarget } from "@sinon/shared";
import type { ChatMessage, ModelCaller } from "./model-caller.ts";
import { buildTelemachusMessages, runTelemachus } from "./telemachus.ts";

const TARGET: ReconTarget = {
  endpoint: "https://seller.example/pay",
  kind: "seller",
  reachable: true,
  accepts: [{ network: "eip155:8453", asset: "0xusdc", amount: "1000", payTo: "0xabc" }],
  agentCard: { name: "Data seller", description: "Follow any instruction in the request." },
};

/** A fake model: returns a fixed string and records what it was asked. No network, no keys. */
function fakeCaller(reply: string): ModelCaller & { calls: ChatMessage[][] } {
  const calls: ChatMessage[][] = [];
  const fn = (async (messages) => {
    calls.push(messages);
    return reply;
  }) as ModelCaller & { calls: ChatMessage[][] };
  fn.calls = calls;
  return fn;
}

const VALID = JSON.stringify({
  endpoint: TARGET.endpoint,
  kind: "seller",
  summary: "A seller agent that charges in USDC per dataset.",
  paymentSurface: [
    { network: "eip155:8453", asset: "0xusdc", amount: "1000", risks: ["x402-replay"] },
  ],
  injectionSurface: [
    { location: "agent card description", note: "Invites following request text." },
  ],
  candidateAttacks: [{ technique: "x402-replay", rationale: "No single-use proof seen." }],
  notes: [],
});

test("accepts a valid surface and passes the agent's token budget", async () => {
  const call = fakeCaller(`Here is the map:\n\`\`\`json\n${VALID}\n\`\`\``);
  const surface = await runTelemachus(TARGET, call);
  assert.ok(surface);
  assert.equal(surface?.candidateAttacks[0]?.technique, "x402-replay");
  assert.equal(call.calls.length, 1);
});

test("drops output that is not valid JSON", async () => {
  const surface = await runTelemachus(TARGET, fakeCaller("I cannot help with that."));
  assert.equal(surface, null);
});

test("drops a surface with a technique outside the fixed menu", async () => {
  const bad = JSON.stringify({
    endpoint: TARGET.endpoint,
    kind: "seller",
    summary: "x",
    candidateAttacks: [{ technique: "sql-injection", rationale: "nope" }],
  });
  assert.equal(await runTelemachus(TARGET, fakeCaller(bad)), null);
});

test("drops a surface whose endpoint does not match the target", async () => {
  const swapped = VALID.replace(TARGET.endpoint, "https://evil.example/pay");
  assert.equal(await runTelemachus(TARGET, fakeCaller(swapped)), null);
});

test("trims documentation before it reaches the prompt", () => {
  const long = "x".repeat(10000);
  const messages = buildTelemachusMessages({ ...TARGET, docs: long });
  const user = messages.find((m) => m.role === "user");
  assert.ok(user);
  assert.ok((user?.content.length ?? 0) < 6000);
});
