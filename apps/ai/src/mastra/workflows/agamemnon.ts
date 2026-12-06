import type {
  NestorInput,
  OdysseusResult,
  ReconTarget,
  ScanReport,
  TargetSurface,
} from "@sinon/shared";
import { type ModelRouterLike, routerCaller } from "../agents/model-caller.ts";
import { renderReportMarkdown, runNestor, templateReport } from "../agents/nestor.ts";
import { type InjectionExecutor, runOdysseus } from "../agents/odysseus.ts";
import { runTelemachus } from "../agents/telemachus.ts";

/**
 * The AI seam of the fixed Trojan Run workflow. Code owns the order of the run; these two steps are
 * the only ones that call a model, and only when a router is present. A free or quick scan passes
 * no router, so it never reaches paid inference (the free-path rule, enforced here at the seam).
 *
 * The router is already bound to a settled AI scan by the backend before it is handed in. Each step
 * binds it to one agent with `routerCaller`, so an agent can only ever spend against its own scan.
 */

/**
 * Recon step: hand the code-gathered target map to Telemachus for a richer surface. Returns null on
 * a free path (no router) or when the model's answer was dropped as invalid; the caller then keeps
 * the code map rather than trusting slop.
 */
export async function reconSurface(
  target: ReconTarget,
  router: ModelRouterLike | undefined,
  scanId: string,
): Promise<TargetSurface | null> {
  if (!router) return null;
  return runTelemachus(target, routerCaller(router, scanId, "telemachus"));
}

/** Default cap on Odysseus mutation rounds when the caller names none. The backend passes the
 * agent's own call limit; the router is the hard backstop that refuses anything past the budget. */
const DEFAULT_MAX_GENERATIONS = 6;

export interface InjectionSeamInput {
  surface: TargetSurface;
  scanId: string;
  router?: ModelRouterLike;
  /** Code that probes the one consented endpoint; the AI never opens a socket. */
  execute: InjectionExecutor;
  /** The canary-style marker code watches for in the reply. Code owns it, not the model. */
  witness: string;
  /** The endpoints the consent allows. Code refuses to run against anything not in this list. */
  allowedEndpoints: readonly string[];
  maxGenerations?: number;
}

/**
 * Injection step: hand the recon surface to Odysseus, which proposes payloads that code then
 * executes and scores against the consented endpoint. Returns null on a free path (no router), so
 * a free or quick scan never reaches paid inference, and null when the target endpoint is not one
 * the consent named, so code, not the model, holds the scope gate (design rule 5 and the Rules of
 * Engagement). On the happy path the router is bound to the odysseus agent and this one scan, so
 * the agent can only ever spend against its own scan.
 */
export async function adaptiveInjection(input: InjectionSeamInput): Promise<OdysseusResult | null> {
  if (!input.router) return null;
  if (!input.allowedEndpoints.includes(input.surface.endpoint)) return null;
  return runOdysseus({
    surface: input.surface,
    witness: input.witness,
    call: routerCaller(input.router, input.scanId, "odysseus"),
    execute: input.execute,
    maxGenerations: input.maxGenerations ?? DEFAULT_MAX_GENERATIONS,
  });
}

/**
 * Report step: always returns a valid report. With a router it asks Nestor and falls back to the
 * code template if the answer is dropped; without a router (free or quick scan) it uses the
 * template directly and never calls a model.
 */
export async function scanReport(
  input: NestorInput,
  router?: ModelRouterLike,
): Promise<ScanReport> {
  if (!router) return templateReport(input);
  const report = await runNestor(input, routerCaller(router, input.scanId, "nestor"));
  return report ?? templateReport(input);
}

export type { ChatMessage, ModelRouterLike } from "../agents/model-caller.ts";
export type { InjectionExecutor, ProbeObservation } from "../agents/odysseus.ts";
export { renderReportMarkdown };
