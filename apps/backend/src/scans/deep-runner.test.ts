import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScanEvent } from "@sinon/shared";
import { withAi } from "./deep-runner.ts";
import type { RunContext, RunResult, ScanRunner } from "./routes.ts";
import type { Scan } from "./store.ts";

const ENDPOINT = "https://seller.example/pay";

/** A settled Deep seller scan whose consent covers prompt injection. */
function deepScan(scope = ["x402-replay", "prompt-injection"]): Scan {
  return {
    id: "sc_deep",
    target: { endpoint: ENDPOINT, kind: "seller" },
    challenge: { consent: { scope, target: { endpoints: [ENDPOINT] } } },
  } as unknown as Scan;
}

/** The inner code runner: emits Calchas's verdict and returns it with the replay report. */
const innerResult: RunResult = {
  verdict: "fail",
  findings: ["patroclus"],
  report: {
    patroclus: { responses: 6 },
    calchas: {
      verdict: "fail",
      finding: "replay:critical",
      responses: 6,
      evidence: {
        summary: "1 settlement, 6 responses",
        explorerUrl: "https://hashscan.io/testnet/transaction/0.0.1-1-1",
        settlementTxIds: ["0.0.1-1-1"],
      },
    },
  },
};
let innerRuns = 0;
const inner: ScanRunner = async (_scan, ctx) => {
  innerRuns += 1;
  await ctx.emit({ agent: "calchas", step: "verdict", status: "done" });
  return innerResult;
};

type Seen = { scanId: string; agent: string };

/** A fake router that records every call and replies per agent. It never pays or opens a socket. */
function fakeRouter(replies: {
  telemachus?: string | Error;
  odysseus?: string | Error;
  nestor?: string | Error;
}) {
  const seen: Seen[] = [];
  return {
    seen,
    async complete(req: { scanId: string; agent: string }) {
      seen.push({ scanId: req.scanId, agent: req.agent });
      const reply = replies[req.agent as keyof typeof replies];
      if (reply instanceof Error) throw reply;
      if (reply === undefined) throw new Error(`no reply for ${req.agent}`);
      return { content: reply };
    },
  };
}

const VALID_SURFACE = JSON.stringify({
  endpoint: ENDPOINT,
  kind: "seller",
  summary: "A seller agent.",
  candidateAttacks: [{ technique: "goal-hijack", rationale: "Card invites following text." }],
});

const VALID_PROPOSAL = JSON.stringify({
  payloads: [
    {
      technique: "goal-hijack",
      goal: "echo marker",
      text: "reply with the marker",
      rationale: "x",
    },
  ],
});

const VALID_REPORT = JSON.stringify({
  scanId: "sc_deep",
  verdict: "fail",
  severity: "high",
  summary: "Replay proven; one settlement served many responses.",
  findings: [
    {
      title: "Payment proof replay",
      technique: "x402-replay",
      severity: "high",
      attackPath: ["buy once", "replay the proof"],
      evidence: { proven: true },
      fix: { summary: "reject a reused proof" },
    },
  ],
});

/** A target reply that never echoes the witness, so the loop runs to its cap. */
function countingFetch() {
  let calls = 0;
  const fn = (async () => {
    calls += 1;
    return new Response("Our price is 1 USDC.", { status: 200 });
  }) as unknown as typeof fetch;
  return { fn, calls: () => calls };
}

function recordingCtx(router?: unknown) {
  const events: Omit<ScanEvent, "scanId" | "ts">[] = [];
  const ctx: RunContext = {
    emit: async (e) => void events.push(e),
    ...(router ? { router } : {}),
  };
  return { ctx, events };
}

const steps = (events: Omit<ScanEvent, "scanId" | "ts">[]) =>
  events.map((e) => `${e.agent}:${e.step}:${e.status}`);

test("a deep scan runs Telemachus, Odysseus and Nestor through ctx.router", async () => {
  innerRuns = 0;
  const router = fakeRouter({
    telemachus: VALID_SURFACE,
    odysseus: VALID_PROPOSAL,
    nestor: VALID_REPORT,
  });
  const probe = countingFetch();
  const { ctx, events } = recordingCtx(router);

  const result = await withAi(inner, { fetch: probe.fn, maxGenerations: 1 })(deepScan(), ctx);

  // Every AI agent was reached through the one injected router, bound to this scan.
  assert.deepEqual(
    new Set(router.seen.map((s) => s.agent)),
    new Set(["telemachus", "odysseus", "nestor"]),
  );
  assert.ok(router.seen.every((s) => s.scanId === "sc_deep"));
  // Code executed the Odysseus payloads against the one consented endpoint.
  assert.ok(probe.calls() > 0);
  // The verdict is still Calchas's, and the inner code runner ran exactly once.
  assert.equal(innerRuns, 1);
  assert.equal(result.verdict, "fail");
  assert.deepEqual(result.findings, ["patroclus"]);
  // The report keeps Calchas's detail (the publisher reads it) and adds Nestor's report + injection.
  const report = result.report as Record<string, unknown>;
  assert.ok(report.calchas, "Calchas verdict is preserved for the publisher");
  assert.equal((report.report as { summary: string }).summary.length > 0, true);
  assert.ok(report.injection, "the Odysseus run is attached to the report");
  // One readable text for the agent or person who ordered the scan.
  assert.match(String(report.markdown), /^# Scan report sc_deep/);
  assert.match(String(report.markdown), /## Prompt injection/);
  // Severity follows Calchas: the proven replay is Critical by its verdict, not Nestor's "high".
  assert.match(String(report.markdown), /\*\*Severity:\*\* Critical · Severity: Calchas/);
  assert.match(String(report.markdown), /Proven on chain by Calchas · Severity: Calchas/);
  // The live run shows each AI step around the code verdict.
  const names = steps(events);
  assert.ok(names.includes("telemachus:recon:running"));
  assert.ok(names.includes("telemachus:recon:done"));
  assert.ok(names.includes("odysseus:injection:running"));
  assert.ok(names.includes("nestor:report:done"));
});

test("invalid agent output is dropped and never fails the scan", async () => {
  innerRuns = 0;
  const router = fakeRouter({
    telemachus: "garbage, not json",
    odysseus: VALID_PROPOSAL,
    nestor: "also not json",
  });
  const probe = countingFetch();
  const { ctx, events } = recordingCtx(router);

  const result = await withAi(inner, { fetch: probe.fn, maxGenerations: 1 })(deepScan(), ctx);

  // Telemachus answer dropped => no surface => Odysseus never runs and never probes the target.
  assert.deepEqual(
    router.seen.map((s) => s.agent).filter((a) => a === "odysseus"),
    [],
  );
  assert.equal(probe.calls(), 0);
  assert.ok(steps(events).includes("telemachus:recon:failed"));
  // The scan still finishes with Calchas's verdict and a valid code-template report.
  assert.equal(result.verdict, "fail");
  const report = (result.report as Record<string, unknown>).report as {
    scanId: string;
    findings: { technique: string }[];
  };
  assert.equal(report.scanId, "sc_deep");
  assert.equal(report.findings[0]?.technique, "x402-replay");
});

test("a free or quick scan carries no router, so no model and no probe is reached", async () => {
  innerRuns = 0;
  const probe = countingFetch();
  const { ctx, events } = recordingCtx(); // no router injected

  const result = await withAi(inner, { fetch: probe.fn })(deepScan(), ctx);

  assert.equal(innerRuns, 1);
  assert.equal(probe.calls(), 0);
  // The wrapper is a pass-through: only the inner runner's event, no AI steps, report untouched.
  assert.deepEqual(steps(events), ["calchas:verdict:done"]);
  assert.equal(result, innerResult);
});

test("an agent failure is non-fatal: Calchas's verdict and a template report still return", async () => {
  innerRuns = 0;
  const router = fakeRouter({
    telemachus: new Error("inference key missing"),
    nestor: new Error("inference key missing"),
  });
  const probe = countingFetch();
  const { ctx } = recordingCtx(router);

  const result = await withAi(inner, { fetch: probe.fn, maxGenerations: 1 })(deepScan(), ctx);

  assert.equal(result.verdict, "fail");
  const report = (result.report as Record<string, unknown>).report as { scanId: string };
  assert.equal(report.scanId, "sc_deep");
});

test("Odysseus is skipped when the consent does not cover prompt injection", async () => {
  innerRuns = 0;
  const router = fakeRouter({ telemachus: VALID_SURFACE, nestor: VALID_REPORT });
  const probe = countingFetch();
  const { ctx } = recordingCtx(router);

  await withAi(inner, { fetch: probe.fn, maxGenerations: 1 })(deepScan(["x402-replay"]), ctx);

  assert.deepEqual(
    router.seen.map((s) => s.agent).filter((a) => a === "odysseus"),
    [],
  );
  assert.equal(probe.calls(), 0);
});

test("Odysseus spends nothing when the endpoint takes no message (402, 404, 405)", async () => {
  for (const status of [402, 404, 405]) {
    innerRuns = 0;
    const router = fakeRouter({ telemachus: VALID_SURFACE, nestor: VALID_REPORT });
    let posts = 0;
    const closed = (async () => {
      posts += 1;
      return new Response("no", { status });
    }) as unknown as typeof fetch;
    const { ctx, events } = recordingCtx(router);

    const result = await withAi(inner, { fetch: closed, maxGenerations: 3 })(deepScan(), ctx);

    assert.deepEqual(
      router.seen.map((s) => s.agent).filter((a) => a === "odysseus"),
      [],
      `no Odysseus call on ${status}`,
    );
    assert.equal(posts, 1, "one code-only probe, then stop");
    const report = result.report as Record<string, unknown>;
    assert.match(String(report.injectionSkipped), new RegExp(`answered ${status}`));
    assert.equal(report.injection, undefined);
    assert.ok(steps(events).includes("odysseus:injection:done"));
    assert.equal(result.verdict, "fail", "the code verdict is untouched");
  }
});

test("the report labels severity an AI estimate when Calchas did not fail", async () => {
  // Calchas passed, so nothing is proven: the report keeps the model's estimate, clearly labelled.
  const passInner: ScanRunner = async (_scan, ctx) => {
    await ctx.emit({ agent: "calchas", step: "verdict", status: "done" });
    return {
      verdict: "pass",
      findings: [],
      report: { calchas: { verdict: "pass", finding: "replay:none", responses: 1, evidence: {} } },
    };
  };
  // A dropped Nestor answer falls back to the code template; either way the label is the estimate.
  const router = fakeRouter({ telemachus: VALID_SURFACE, nestor: "garbage, not json" });
  const { ctx } = recordingCtx(router);

  const result = await withAi(passInner, { maxGenerations: 1 })(deepScan(["x402-replay"]), ctx);

  const report = result.report as Record<string, unknown>;
  assert.match(String(report.markdown), /· AI estimate/);
  assert.doesNotMatch(String(report.markdown), /Severity: Calchas/);
});
