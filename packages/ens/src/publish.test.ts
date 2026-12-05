import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildVerdict,
  labelForEndpoint,
  reportHash,
  type ScanReport,
  statusOf,
} from "./publish.ts";
import { Verdict } from "./verdict.ts";

const report: ScanReport = {
  v: 1,
  scanId: "sc_1",
  package: "quick",
  target: { endpoint: "https://achilles.sinonai.xyz/api/data", hederaAccount: "0.0.11740245" },
  verdict: "fail",
  findings: "replay:critical",
  evidence: {
    summary: "1 settlement, 8 responses",
    settlementTxIds: ["0.0.7162784-1796466616-115140191"],
  },
  ts: "2026-12-05T10:00:00.000Z",
};

test("not proven is published as inconclusive, never pass", () => {
  assert.equal(statusOf("not-proven"), "inconclusive");
  assert.equal(statusOf("fail"), "fail");
});

test("the report hash is stable and changes with any field", () => {
  const h = reportHash(report);
  assert.match(h, /^0x[0-9a-f]{64}$/);
  assert.equal(reportHash({ ...report, evidence: { ...report.evidence } }), h);
  assert.notEqual(reportHash({ ...report, findings: "replay:none" }), h);
  assert.notEqual(reportHash({ ...report, evidence: { ...report.evidence, summary: "x" } }), h);
});

test("the verdict is valid, points at the reports topic and expires in 30 days", () => {
  const v = buildVerdict(report, reportHash(report), "0.0.11740220");
  assert.ok(Verdict.safeParse(v).success);
  assert.equal(v.hcsTopic, "0.0.11740220");
  assert.equal(v.target, "0.0.11740245");
  assert.equal(v.expires, "2027-01-04T10:00:00.000Z");
});

test("labels come from the target host", () => {
  assert.equal(labelForEndpoint("https://researchbot.app/api"), "researchbot");
  assert.equal(labelForEndpoint("https://Achilles.sinonai.xyz/x"), "achilles");
  assert.equal(labelForEndpoint("https://my_agent.example.com"), "my-agent");
});
