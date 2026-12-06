import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "@hiero-ledger/sdk";
import type { Published, ScanReport } from "@sinon/ens/node";
import type { CalchasVerdict } from "../modules/calchas.ts";
import { createVerdictPublisher, toScanReport } from "./publish-verdict.ts";
import type { RunResult } from "./routes.ts";
import type { Scan } from "./store.ts";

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

const published: Published = {
  name: "achilles-buyer.sinonai.eth",
  reportHash: "0xhash",
  hcsTx: "0.0.11740220-1-1",
  hcsExplorerUrl: "https://hashscan.io/testnet/transaction/0.0.11740220-1-1",
  verdictTx: "0xdef",
};

// The scan at publish time, as production sees it: scan.report is not written yet, the verdict
// lives in the fresh result. A publisher that read scan.report would see no verdict and skip.
const scanWithoutReport = {
  id: "sc_live",
  target: { endpoint: "https://achilles-buyer.test/api" },
  challenge: { consent: { target: { hederaAccount: "0.0.777" } } },
} as unknown as Scan;

function publisherWithFake(record: (report: ScanReport) => void) {
  return createVerdictPublisher({
    network: "hedera:testnet",
    hcs: {} as unknown as Client,
    reportsTopicId: "0.0.11740220",
    ethRpcUrl: "https://sepolia.test/rpc",
    calchasPrivateKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
    ensUserRegistry: "0x0000000000000000000000000000000000000001",
    ensVerdictResolver: "0x0000000000000000000000000000000000000002",
    ensTeamOwner: "0x0000000000000000000000000000000000000003",
    publishResult: async (report) => {
      record(report);
      return published;
    },
  });
}

test("the publisher writes the verdict from the result even before scan.report is stored", async () => {
  let captured: ScanReport | undefined;
  const publisher = publisherWithFake((report) => {
    captured = report;
  });
  assert.ok(publisher);
  const result: RunResult = {
    verdict: "fail",
    findings: ["patroclus"],
    report: { calchas: verdict },
  };
  const out = await publisher(scanWithoutReport, result);
  assert.deepEqual(out, published);
  assert.ok(captured, "publishResult must be called with a non-null report");
  assert.equal(captured.scanId, "sc_live");
  assert.equal(captured.verdict, "fail");
  assert.equal(captured.findings, "replay:critical");
  assert.equal(captured.target.hederaAccount, "0.0.777");
});

test("the publisher skips when the result carries no Calchas verdict", async () => {
  let called = false;
  const publisher = publisherWithFake(() => {
    called = true;
  });
  assert.ok(publisher);
  const result: RunResult = { verdict: "not-proven", findings: [], report: {} };
  const out = await publisher(scanWithoutReport, result);
  assert.equal(out, null);
  assert.equal(called, false);
});
