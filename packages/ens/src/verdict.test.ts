import assert from "node:assert/strict";
import { test } from "node:test";
import {
  effectiveStatus,
  textsToVerdict,
  VERDICT_KEYS,
  type Verdict,
  verdictToTexts,
} from "./verdict.ts";

const verdict: Verdict = {
  status: "fail",
  lastScan: "2026-12-05T08:00:00.000Z",
  expires: "2027-01-04T08:00:00.000Z",
  findings: "replay:critical,overpay:none,injection:low",
  reportHash: "0xabc",
  hcsTopic: "0.0.11740220",
  target: "0.0.11740245",
};

test("a verdict round-trips through text records", () => {
  const texts = Object.fromEntries(verdictToTexts(verdict).map((t) => [t.key, t.value]));
  assert.deepEqual(Object.keys(texts), [...VERDICT_KEYS]);
  assert.deepEqual(textsToVerdict(texts), verdict);
});

test("a missing record means no verdict, never a pass", () => {
  const texts = Object.fromEntries(verdictToTexts(verdict).map((t) => [t.key, t.value]));
  assert.equal(textsToVerdict({ ...texts, "sinon:status": null }), null);
  assert.equal(textsToVerdict({}), null);
});

test("an expired verdict reads as expired", () => {
  assert.equal(effectiveStatus(verdict, new Date("2027-02-01")), "expired");
  assert.equal(effectiveStatus(verdict, new Date("2026-12-10")), "fail");
});

test("invalid verdicts are rejected before writing", () => {
  assert.throws(() => verdictToTexts({ ...verdict, hcsTopic: "topic" }));
});
