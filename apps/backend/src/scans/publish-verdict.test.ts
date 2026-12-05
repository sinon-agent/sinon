import assert from "node:assert/strict";
import { test } from "node:test";
import type { CalchasVerdict } from "../modules/calchas.ts";
import { createVerdictPublisher, toScanReport } from "./publish-verdict.ts";

const verdict: CalchasVerdict = {
  verdict: "fail",
  responses: 6,
  settlements: 1,
  finding: "replay:critical",
  evidence: {
    summary: "1 settlement, 6 responses",
    explorerUrl: "https://hashscan.io/testnet/transaction/0.0.1-1-1",
    settlementTxIds: ["0.0.1-1-1"],
    paid: { network: "hedera:testnet", asset: "0.0.0", amount: "10000000", payTo: "0.0.2" },
  },
};

test("toScanReport maps the Calchas verdict into the public report", () => {
  const scan = {
    id: "sc_1",
    package: "quick",
    target: { endpoint: "https://researchbot.app/data" },
    report: { calchas: verdict },
  };
  const report = toScanReport(scan, "fail", "0.0.555", "2026-12-05T00:00:00.000Z");
  assert.ok(report);
  assert.equal(report.scanId, "sc_1");
  assert.equal(report.verdict, "fail");
  assert.equal(report.findings, "replay:critical");
  assert.equal(report.target.hederaAccount, "0.0.555");
  assert.deepEqual(report.evidence.settlementTxIds, ["0.0.1-1-1"]);
  assert.equal(report.evidence.explorerUrl, "https://hashscan.io/testnet/transaction/0.0.1-1-1");
});

test("toScanReport is null when the report carries no Calchas verdict", () => {
  const scan = { id: "sc_2", target: { endpoint: "https://x.test/a" }, report: {} };
  assert.equal(toScanReport(scan, "pass", undefined, "2026-12-05T00:00:00.000Z"), null);
});

test("the publisher is disabled (undefined) when the ENS and HCS env is not set", () => {
  const publisher = createVerdictPublisher({ network: "hedera:testnet" });
  assert.equal(publisher, undefined);
});
