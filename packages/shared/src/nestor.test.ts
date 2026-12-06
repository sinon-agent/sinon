import assert from "node:assert/strict";
import { test } from "node:test";
import { ScanReport } from "./nestor.ts";

test("ScanReport accepts a proven replay finding with a code fix", () => {
  const parsed = ScanReport.parse({
    scanId: "sc_abc",
    verdict: "fail",
    severity: "high",
    summary: "The seller settled once but served four responses.",
    findings: [
      {
        title: "Payment proof can be replayed",
        technique: "x402-replay",
        severity: "high",
        attackPath: ["Buy once", "Re-send the same proof", "Receive a second response"],
        evidence: { proven: true, txId: "0.0.1@1", responses: 4 },
        fix: {
          summary: "Record each settlement id and reject a repeat.",
          code: "if (seen.has(id)) return reject(id);",
          language: "typescript",
        },
      },
    ],
    recommendations: ["Track settlement ids for the asset's finality window."],
  });
  assert.equal(parsed.findings.length, 1);
  assert.equal(parsed.findings[0]?.evidence.proven, true);
});

test("ScanReport defaults findings and recommendations to empty lists", () => {
  const parsed = ScanReport.parse({
    scanId: "sc_clean",
    verdict: "pass",
    severity: "info",
    summary: "No module reproduced a loss.",
  });
  assert.deepEqual(parsed.findings, []);
  assert.deepEqual(parsed.recommendations, []);
});

test("ScanReport rejects a severity outside the scale", () => {
  const result = ScanReport.safeParse({
    scanId: "sc_bad",
    verdict: "fail",
    severity: "catastrophic",
    summary: "x",
  });
  assert.equal(result.success, false);
});
