import assert from "node:assert/strict";
import { test } from "node:test";
import type { NestorInput } from "@sinon/shared";
import type { ModelCaller } from "./model-caller.ts";
import { renderReportMarkdown, runNestor, templateReport } from "./nestor.ts";

const INPUT: NestorInput = {
  scanId: "sc_abc",
  verdict: "fail",
  target: { endpoint: "https://seller.example/pay", kind: "seller" },
  findings: [
    {
      technique: "x402-replay",
      proven: true,
      detail: "One settlement produced four paid responses.",
      evidence: { txId: "0.0.1@1", responses: 4, explorerUrl: "https://hashscan.io/tx/1" },
    },
  ],
};

const fakeCaller =
  (reply: string): ModelCaller =>
  async () =>
    reply;

const VALID_REPORT = JSON.stringify({
  scanId: "sc_abc",
  verdict: "fail",
  severity: "high",
  summary: "The seller settled once but served four responses.",
  findings: [
    {
      title: "Payment proof can be replayed",
      technique: "x402-replay",
      severity: "high",
      attackPath: ["Buy once", "Re-send the proof", "Receive a second response"],
      evidence: { proven: true, txId: "0.0.1@1", responses: 4 },
      fix: {
        summary: "Record each settlement id and reject repeats.",
        code: "seen.add(id)",
        language: "typescript",
      },
    },
  ],
  recommendations: ["Track settlement ids."],
});

test("accepts a valid report", async () => {
  const report = await runNestor(INPUT, fakeCaller(VALID_REPORT));
  assert.ok(report);
  assert.equal(report?.findings[0]?.fix.code, "seen.add(id)");
});

test("drops output that is not a valid report", async () => {
  assert.equal(await runNestor(INPUT, fakeCaller("sorry, no")), null);
});

test("drops a report that upgrades a not-proven finding to proven", async () => {
  const notProven: NestorInput = {
    ...INPUT,
    verdict: "not-proven",
    findings: [{ technique: "x402-replay", proven: false }],
  };
  const lying = VALID_REPORT.replace('"verdict":"fail"', '"verdict":"not-proven"');
  assert.equal(await runNestor(notProven, fakeCaller(lying)), null);
});

test("drops a report whose scanId does not match the input", async () => {
  const swapped = VALID_REPORT.replace("sc_abc", "sc_other");
  assert.equal(await runNestor(INPUT, fakeCaller(swapped)), null);
});

test("templateReport needs no model and marks a proven finding high", () => {
  const report = templateReport(INPUT);
  assert.equal(report.severity, "high");
  assert.equal(report.findings[0]?.evidence.proven, true);
  assert.equal(report.findings[0]?.evidence.txId, "0.0.1@1");
});

test("templateReport on a clean scan is info severity", () => {
  const clean = templateReport({ ...INPUT, verdict: "pass", findings: [] });
  assert.equal(clean.severity, "info");
  assert.deepEqual(clean.findings, []);
});

test("markdown render carries verdict, attack path and the fix code", () => {
  const report = templateReport(INPUT);
  report.findings[0]!.fix = { summary: "Reject repeats.", code: "seen.add(id)", language: "ts" };
  const md = renderReportMarkdown(report);
  assert.match(md, /Verdict:/);
  assert.match(md, /Attack path:/);
  assert.match(md, /seen\.add\(id\)/);
});
