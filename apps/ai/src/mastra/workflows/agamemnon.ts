import type { NestorInput, ReconTarget, ScanReport, TargetSurface } from "@sinon/shared";
import { type ModelRouterLike, routerCaller } from "../agents/model-caller.ts";
import { runNestor, templateReport } from "../agents/nestor.ts";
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
