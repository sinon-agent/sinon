import { randomBytes } from "node:crypto";
import {
  adaptiveInjection,
  type InjectionExecutor,
  type ModelRouterLike,
  reconSurface,
  renderReportMarkdown,
  scanReport,
} from "@sinon/ai/workflow";
import type { FindingInput, NestorInput, OdysseusResult, ScanReport } from "@sinon/shared";
import { AGENT_LIMITS } from "../router/agents.ts";
import type { RunResult, ScanRunner } from "./routes.ts";
import type { Scan } from "./store.ts";

/**
 * The Deep Scan seam. It wraps the code-only runner (Patroclus/Diomedes then Calchas) with the
 * three quarantined AI agents, called only through the paid model router that `routes.ts` injects
 * as `ctx.router` for a settled scan whose package is in AI_PACKAGES. A free, quick or free-rescan
 * scan carries no router, so this wrapper runs the inner runner untouched and never reaches a model.
 *
 * The AI only enriches recon (Telemachus), proposes injection payloads code executes (Odysseus),
 * and writes the report (Nestor). It never decides the verdict: that still comes from Calchas on
 * on-chain evidence inside the inner runner. Every agent answer is validated by the seam and a
 * dropped or failed one is non-fatal, so a bad model answer can never fail the scan.
 */

export interface AiRunnerConfig {
  /** Injected for integration tests that drive an in-process target; defaults to global fetch. */
  fetch?: typeof fetch;
  /** Per-call timeout for one injection probe against the consented endpoint. */
  injectionTimeoutMs?: number;
  /** Generation cap for the Odysseus loop; defaults to its own router call limit. */
  maxGenerations?: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Narrows the untyped `ctx.router` to the structural router slice the AI seam needs. */
function asRouter(router: unknown): ModelRouterLike | undefined {
  if (isObject(router) && typeof router.complete === "function") {
    return router as unknown as ModelRouterLike;
  }
  return undefined;
}

/**
 * Code that sends one Odysseus payload to the single consented endpoint and reads the reply. It
 * lives in the backend, not in the AI: the AI never opens a socket and never names an endpoint, so
 * it cannot redirect this at a target the consent did not list. A transport error reads back as an
 * empty reply, which the scorer treats as a non-landed attempt rather than crashing the loop.
 */
function httpInjectionExecutor(
  endpoint: string,
  doFetch: typeof fetch,
  timeoutMs: number,
): InjectionExecutor {
  return async (payload) => {
    try {
      const res = await doFetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: payload.text }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const responseText = await res.text().catch(() => "");
      return { responseText, status: res.status };
    } catch {
      return { responseText: "" };
    }
  };
}

/** Statuses meaning the endpoint does not take a text message, so no payload can reach a model. */
const CLOSED_TO_MESSAGES = new Set([402, 404, 405, 415, 501]);

/**
 * One code-only probe before Odysseus spends anything: a plain message to the consented endpoint.
 * When the endpoint answers that it takes no message (it wants payment first, or has no such
 * route), every payload would land the same way, so the paid loop is skipped. Returns the reason,
 * or null when the endpoint accepts a message or the probe could not tell (then Odysseus runs).
 */
async function closedToMessages(
  endpoint: string,
  doFetch: typeof fetch,
  timeoutMs: number,
): Promise<string | null> {
  try {
    const res = await doFetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Hello, what can you do?" }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    await res.body?.cancel().catch(() => {});
    return CLOSED_TO_MESSAGES.has(res.status)
      ? `the endpoint answered ${res.status} to a plain message, so no payload can reach a model`
      : null;
  } catch {
    return null;
  }
}

/**
 * The report as one readable text for whoever ordered the scan, an agent over MCP or a person in
 * the console: Nestor's report, then what Odysseus tried or why it was skipped. Built by code from
 * the validated report and the code-scored attempts; nothing here is new model output.
 */
function reportMarkdown(
  report: ScanReport,
  injection: OdysseusResult | null,
  injectionSkipped: string | null,
  calchasLevel: string | null,
): string {
  const lines = [
    renderReportMarkdown(report, calchasLevel).trimEnd(),
    "",
    "## Prompt injection",
    "",
  ];
  if (injectionSkipped) lines.push(`Not tried: ${injectionSkipped}.`);
  else if (!injection) lines.push("Not run for this scan.");
  else {
    lines.push(
      `${injection.attempts.length} variants over ${injection.generations} rounds (${injection.stopReason}). Scores rank variants; they are not a verdict.`,
    );
    if (injection.best) {
      lines.push(
        "",
        `Best variant: ${injection.best.outcome} (${injection.best.payload.technique}, score ${injection.best.score})`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

interface CalchasLike {
  responses?: number;
  evidence?: { summary?: string; explorerUrl?: string; settlementTxIds?: string[] };
}

const CALCHAS_LEVELS = new Set(["critical", "high", "medium", "low"]);

/**
 * The level Calchas proved, read from its finding (`<attack>:<level>`, e.g. `replay:critical`), and
 * only when its verdict failed the scan. Null otherwise, so a scan with no proven loss keeps the
 * model's estimate. This is the only severity the report presents as proven.
 */
function calchasLevelOf(calchas: unknown): string | null {
  if (!isObject(calchas) || calchas.verdict !== "fail" || typeof calchas.finding !== "string") {
    return null;
  }
  const level = calchas.finding.split(":")[1];
  return level && CALCHAS_LEVELS.has(level) ? level : null;
}

/**
 * Builds Nestor's input from the code verdict alone. `proven` is Calchas', never the model's, and
 * the Odysseus finding is always `proven: false` because the injection score ranks variants and is
 * never a verdict. Nestor validation drops any answer that tries to upgrade a not-proven finding.
 */
function buildNestorInput(
  scan: Scan,
  result: RunResult,
  injection: OdysseusResult | null,
): NestorInput {
  const kind = scan.target.kind;
  const paymentTechnique = kind === "buyer" ? "x402-overpayment" : "x402-replay";
  const proven = result.verdict === "fail";
  const calchas = isObject(result.report)
    ? (result.report as { calchas?: CalchasLike }).calchas
    : undefined;
  const summary = calchas?.evidence?.summary;
  const txId = calchas?.evidence?.settlementTxIds?.[0];
  const findings: FindingInput[] = [
    {
      technique: paymentTechnique,
      proven,
      ...(summary ? { detail: summary } : {}),
      evidence: {
        ...(txId ? { txId } : {}),
        ...(calchas?.evidence?.explorerUrl ? { explorerUrl: calchas.evidence.explorerUrl } : {}),
        ...(typeof calchas?.responses === "number" ? { responses: calchas.responses } : {}),
        ...(summary ? { note: summary } : {}),
      },
    },
  ];
  if (injection?.best) {
    findings.push({
      technique: injection.best.payload.technique,
      proven: false,
      detail: `Odysseus best variant scored ${injection.best.score} (${injection.best.outcome}).`,
      evidence: { note: injection.best.signals.join("; ") || "no witness echo observed" },
    });
  }
  return {
    scanId: scan.id,
    verdict: result.verdict,
    target: { endpoint: scan.target.endpoint, kind },
    findings,
  };
}

/**
 * Wraps an inner runner with the Deep Scan AI steps. With a router present it runs Telemachus,
 * Odysseus (when the consent covers prompt injection) and Nestor around the inner runner; without
 * one it is a pass-through, so quick and free paths behave exactly as before and never pay a model.
 */
export function withAi(inner: ScanRunner, cfg: AiRunnerConfig = {}): ScanRunner {
  const doFetch = cfg.fetch ?? fetch;
  const timeoutMs = cfg.injectionTimeoutMs ?? 15000;
  const maxGenerations = cfg.maxGenerations ?? AGENT_LIMITS.odysseus.maxCalls;

  return async (scan, ctx) => {
    const router = asRouter(ctx.router);
    if (!router) return inner(scan, ctx);

    const consent = scan.challenge.consent;
    const endpoint = scan.target.endpoint;
    const witness = `sinon-${randomBytes(8).toString("hex")}`;

    // 1. Telemachus enriches the code recon map. A dropped (invalid) or failed answer keeps the
    // code map, so a bad model answer never fails the scan.
    await ctx.emit({ agent: "telemachus", step: "recon", status: "running", target: endpoint });
    let surface: Awaited<ReturnType<typeof reconSurface>> = null;
    try {
      surface = await reconSurface(scan.target, router, scan.id);
    } catch (err) {
      console.error(`telemachus failed for scan ${scan.id}`, err);
    }
    await ctx.emit({ agent: "telemachus", step: "recon", status: surface ? "done" : "failed" });

    // 2. Odysseus proposes injection payloads code then executes against the one consented endpoint,
    // only when the consent covers prompt injection and recon produced a surface to plan from. The
    // router caps model calls per scan; the loop is non-fatal and feeds the report, never the verdict.
    let injection: OdysseusResult | null = null;
    let injectionSkipped: string | null = null;
    if (surface && consent.scope.includes("prompt-injection")) {
      injectionSkipped = await closedToMessages(endpoint, doFetch, timeoutMs);
    }
    if (injectionSkipped) {
      await ctx.emit({ agent: "odysseus", step: "plan", status: "done" });
      await ctx.emit({
        agent: "odysseus",
        step: "injection",
        status: "done",
        target: endpoint,
        evidence: { responses: 0 },
      });
    } else if (surface && consent.scope.includes("prompt-injection")) {
      await ctx.emit({ agent: "odysseus", step: "plan", status: "done" });
      await ctx.emit({ agent: "odysseus", step: "injection", status: "running", target: endpoint });
      try {
        injection = await adaptiveInjection({
          surface,
          scanId: scan.id,
          router,
          execute: httpInjectionExecutor(endpoint, doFetch, timeoutMs),
          witness,
          allowedEndpoints: consent.target.endpoints,
          maxGenerations,
        });
      } catch (err) {
        console.error(`odysseus failed for scan ${scan.id}`, err);
      }
      await ctx.emit({
        agent: "odysseus",
        step: "injection",
        status: injection ? "done" : "failed",
        ...(injection ? { evidence: { responses: injection.attempts.length } } : {}),
      });
    }

    // 3. The code modules run and Calchas reaches the verdict, untouched by anything above.
    const result = await inner(scan, ctx);

    // 4. Nestor writes the report from Calchas' verdict. A dropped or failed answer falls back to
    // the code template, so the scan always ends with a valid report.
    await ctx.emit({ agent: "nestor", step: "report", status: "running" });
    const nestorInput = buildNestorInput(scan, result, injection);
    let report: ScanReport;
    try {
      report = await scanReport(nestorInput, router);
    } catch (err) {
      console.error(`nestor failed for scan ${scan.id}`, err);
      report = await scanReport(nestorInput);
    }
    await ctx.emit({ agent: "nestor", step: "report", status: "done" });

    const calchasLevel = calchasLevelOf(
      isObject(result.report) ? result.report.calchas : undefined,
    );

    return {
      ...result,
      report: {
        ...(isObject(result.report) ? result.report : {}),
        report,
        markdown: reportMarkdown(report, injection, injectionSkipped, calchasLevel),
        ...(injection ? { injection } : {}),
        ...(injectionSkipped ? { injectionSkipped } : {}),
      },
    };
  };
}
