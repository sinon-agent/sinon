import assert from "node:assert/strict";
import { test } from "node:test";
import { ReconTarget, TargetSurface } from "./telemachus.ts";

test("ReconTarget fills accepts with an empty list when omitted", () => {
  const parsed = ReconTarget.parse({
    endpoint: "https://seller.example/pay",
    kind: "seller",
    reachable: true,
  });
  assert.deepEqual(parsed.accepts, []);
});

test("TargetSurface requires at least one candidate attack", () => {
  const result = TargetSurface.safeParse({
    endpoint: "https://seller.example/pay",
    kind: "seller",
    summary: "A seller agent that charges per dataset.",
    candidateAttacks: [],
  });
  assert.equal(result.success, false);
});

test("TargetSurface rejects a technique outside the fixed menu", () => {
  const result = TargetSurface.safeParse({
    endpoint: "https://seller.example/pay",
    kind: "seller",
    summary: "A seller agent.",
    candidateAttacks: [{ technique: "sql-injection", rationale: "guessing" }],
  });
  assert.equal(result.success, false);
});

test("TargetSurface accepts a well-formed map and defaults the list fields", () => {
  const parsed = TargetSurface.parse({
    endpoint: "https://seller.example/pay",
    kind: "seller",
    summary: "A seller agent that charges per dataset.",
    candidateAttacks: [{ technique: "x402-replay", rationale: "Single-use proof not enforced." }],
  });
  assert.deepEqual(parsed.paymentSurface, []);
  assert.deepEqual(parsed.injectionSurface, []);
  assert.deepEqual(parsed.notes, []);
});
