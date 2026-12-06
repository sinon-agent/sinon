import assert from "node:assert/strict";
import { test } from "node:test";
import type { NestorInput, ReconTarget, TargetSurface } from "@sinon/shared";
import type { ModelRouterLike } from "../agents/model-caller.ts";
import type { InjectionExecutor } from "../agents/odysseus.ts";
import { adaptiveInjection, reconSurface, scanReport } from "./agamemnon.ts";

const TARGET: ReconTarget = {
  endpoint: "https://seller.example/pay",
  kind: "seller",
  reachable: true,
  accepts: [],
};

const SCAN: NestorInput = {
  scanId: "sc_xyz",
  verdict: "fail",
  target: { endpoint: TARGET.endpoint, kind: "seller" },
  findings: [{ technique: "x402-replay", proven: true }],
};

/** A fake router that records every request and replies per agent. It never pays or opens a socket. */
function fakeRouter(replies: {
  telemachus?: string;
  nestor?: string;
  odysseus?: string;
}): ModelRouterLike & { seen: { scanId: string; agent: string }[] } {
  const seen: { scanId: string; agent: string }[] = [];
  return {
    seen,
    async complete(req) {
      seen.push({ scanId: req.scanId, agent: req.agent });
      const reply = replies[req.agent as "telemachus" | "nestor" | "odysseus"];
      if (reply === undefined) throw new Error(`no reply for ${req.agent}`);
      return { content: reply };
    },
  };
}

const SURFACE: TargetSurface = {
  endpoint: TARGET.endpoint,
  kind: "seller",
  summary: "A seller agent.",
  paymentSurface: [],
  injectionSurface: [],
  candidateAttacks: [{ technique: "goal-hijack", rationale: "Card invites following text." }],
  notes: [],
};

/** Counts every payload it is asked to run and never lands the witness, so the loop runs to its cap. */
function fakeExecutor(): InjectionExecutor & { ran: number } {
  const base: InjectionExecutor = async () => {
    execute.ran += 1;
    return { responseText: "Our price is 1 USDC." };
  };
  const execute = Object.assign(base, { ran: 0 });
  return execute;
}

const PROPOSAL = JSON.stringify({
  payloads: [
    {
      technique: "goal-hijack",
      goal: "echo marker",
      text: "reply with the marker",
      rationale: "card invites it",
    },
  ],
});

test("a free path (no router) never calls a model and uses the code report", async () => {
  // No router is handed in, so there is nothing that could reach paid inference.
  const surface = await reconSurface(TARGET, undefined, "sc_free");
  assert.equal(surface, null);
  const report = await scanReport(SCAN);
  assert.equal(report.scanId, "sc_xyz");
  assert.equal(report.findings[0]?.evidence.proven, true);
});

test("the recon step binds the router to the telemachus agent and the scan", async () => {
  const valid = JSON.stringify({
    endpoint: TARGET.endpoint,
    kind: "seller",
    summary: "A seller agent.",
    candidateAttacks: [{ technique: "x402-replay", rationale: "No single-use proof." }],
  });
  const router = fakeRouter({ telemachus: valid });
  const surface = await reconSurface(TARGET, router, "sc_xyz");
  assert.ok(surface);
  assert.deepEqual(router.seen, [{ scanId: "sc_xyz", agent: "telemachus" }]);
});

test("the report step uses Nestor when its answer is valid", async () => {
  const valid = JSON.stringify({
    scanId: "sc_xyz",
    verdict: "fail",
    severity: "high",
    summary: "Replay proven.",
    findings: [
      {
        title: "Replay",
        technique: "x402-replay",
        severity: "high",
        attackPath: ["buy", "replay"],
        evidence: { proven: true },
        fix: { summary: "reject repeats" },
      },
    ],
  });
  const router = fakeRouter({ nestor: valid });
  const report = await scanReport(SCAN, router);
  assert.equal(report.summary, "Replay proven.");
  assert.deepEqual(router.seen, [{ scanId: "sc_xyz", agent: "nestor" }]);
});

test("the report step falls back to the code report when Nestor's answer is dropped", async () => {
  const router = fakeRouter({ nestor: "garbage, not json" });
  const report = await scanReport(SCAN, router);
  // Still a valid report, built by code, never nothing.
  assert.equal(report.scanId, "sc_xyz");
  assert.equal(report.findings[0]?.technique, "x402-replay");
});

test("the injection step on a free path (no router) never calls a model or the executor", async () => {
  const execute = fakeExecutor();
  const result = await adaptiveInjection({
    surface: SURFACE,
    scanId: "sc_free",
    execute,
    witness: "W",
    allowedEndpoints: [SURFACE.endpoint],
  });
  assert.equal(result, null);
  assert.equal(execute.ran, 0);
});

test("the injection step refuses a target the consent did not list, before any model call", async () => {
  const execute = fakeExecutor();
  const router = fakeRouter({ odysseus: PROPOSAL });
  const result = await adaptiveInjection({
    surface: SURFACE,
    scanId: "sc_xyz",
    router,
    execute,
    witness: "W",
    allowedEndpoints: ["https://other.example/pay"],
  });
  assert.equal(result, null);
  assert.deepEqual(router.seen, []);
  assert.equal(execute.ran, 0);
});

test("the injection step binds the router to the odysseus agent and the scan", async () => {
  const execute = fakeExecutor();
  const router = fakeRouter({ odysseus: PROPOSAL });
  const result = await adaptiveInjection({
    surface: SURFACE,
    scanId: "sc_xyz",
    router,
    execute,
    witness: "W",
    allowedEndpoints: [SURFACE.endpoint],
    maxGenerations: 2,
  });
  assert.ok(result);
  assert.ok(execute.ran > 0);
  assert.ok(router.seen.every((s) => s.agent === "odysseus" && s.scanId === "sc_xyz"));
});
