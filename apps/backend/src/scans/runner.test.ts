import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScanEvent } from "@sinon/shared";
import type { RunContext, RunResult, ScanRunner } from "./routes.ts";
import { createRunner, withPublish } from "./runner.ts";
import type { Scan } from "./store.ts";

const ctx: RunContext = { emit: async () => {} };
const scan = { id: "sc_test", target: { endpoint: "http://target.test/api" } } as unknown as Scan;

test("a runner without the test buyer keys refuses a paid scan instead of faking a verdict", async () => {
  const runner = createRunner({
    network: "hedera:testnet",
    assets: ["0.0.0"],
    maxPerPayment: "100000000",
  });
  await assert.rejects(
    runner(scan, ctx),
    /PATROCLUS_ACCOUNT_ID and PATROCLUS_PRIVATE_KEY are not set/,
  );
});

const result: RunResult = { verdict: "fail", findings: ["patroclus"] };
const inner: ScanRunner = async () => result;

function recordingCtx() {
  const events: Omit<ScanEvent, "scanId" | "ts">[] = [];
  const ctx: RunContext = {
    emit: async (e) => {
      events.push(e);
    },
  };
  return { ctx, events };
}

test("withPublish emits a publish step and carries the explorer link on success", async () => {
  const { ctx, events } = recordingCtx();
  const out = await withPublish(inner, async () => ({
    name: "achilles.sinonai.eth",
    reportHash: "0xabc",
    hcsTx: "0.0.1-1-1",
    hcsExplorerUrl: "https://hashscan.io/testnet/transaction/0.0.1-1-1",
    verdictTx: "0xdef",
  }))(scan, ctx);
  assert.equal(out.verdict, "fail");
  const publish = events.filter((e) => e.step === "publish");
  assert.deepEqual(
    publish.map((e) => e.status),
    ["running", "done"],
  );
  assert.equal(
    publish[1]?.evidence?.explorerUrl,
    "https://hashscan.io/testnet/transaction/0.0.1-1-1",
  );
});

test("withPublish emits a failed publish step and still returns the verdict when publishing throws", async () => {
  const { ctx, events } = recordingCtx();
  const out = await withPublish(inner, async () => {
    throw new Error("ens rpc down");
  })(scan, ctx);
  assert.equal(out.verdict, "fail");
  assert.deepEqual(
    events.filter((e) => e.step === "publish").map((e) => e.status),
    ["running", "failed"],
  );
});
