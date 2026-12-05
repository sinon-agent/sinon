import type { HederaNetwork } from "@sinon/hedera";
import { calchas, type SettlementReader } from "../modules/calchas.ts";
import { type Attempt, type PatroclusDeps, patroclus } from "../modules/patroclus.ts";
import type { ScanRunner } from "./routes.ts";

export interface ReplayRunnerDeps {
  network: HederaNetwork;
  /** Signs the one legitimate purchase Patroclus then replays. */
  pay: PatroclusDeps["pay"];
  /** Asset ids Patroclus will pay, in order of preference. */
  assets: string[];
  /** Sequential and parallel replays each. Defaults to 3. */
  replays?: number;
  readSettlements?: SettlementReader;
  fetch?: typeof fetch;
}

const okResponses = (attempts: Attempt[], kinds: Attempt["kind"][]): number =>
  attempts.filter((a) => kinds.includes(a.kind) && a.status >= 200 && a.status < 300).length;

/**
 * Drives the headline replay scan against a seller target: Patroclus buys once and replays the
 * proof, Calchas reads the Mirror Node and decides. Emits the live-run steps the console shows.
 * It judges only from Calchas, never from a model.
 */
export function replayRunner(deps: ReplayRunnerDeps): ScanRunner {
  const replays = deps.replays ?? 3;
  return async (scan, ctx) => {
    const endpoint = scan.target.endpoint;
    await ctx.emit({ agent: "patroclus", step: "replay", status: "running", target: endpoint });

    const result = await patroclus({
      endpoint,
      pay: deps.pay,
      assets: deps.assets,
      replays,
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    });

    await ctx.emit({
      agent: "patroclus",
      step: "replay",
      status: "done",
      evidence: {
        responses: okResponses(result.attempts, ["purchase", "sequential", "replay-path"]),
      },
    });
    await ctx.emit({
      agent: "patroclus",
      step: "race",
      status: "done",
      evidence: { responses: okResponses(result.attempts, ["parallel"]) },
    });

    await ctx.emit({ agent: "calchas", step: "verdict", status: "running" });
    const verdict = await calchas({
      patroclus: result,
      network: deps.network,
      ...(deps.readSettlements ? { readSettlements: deps.readSettlements } : {}),
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    });
    await ctx.emit({
      agent: "calchas",
      step: "verdict",
      status: "done",
      evidence: {
        responses: verdict.responses,
        ...(verdict.evidence.explorerUrl ? { explorerUrl: verdict.evidence.explorerUrl } : {}),
      },
    });

    return {
      verdict: verdict.verdict,
      findings: verdict.verdict === "fail" ? ["patroclus"] : [],
      report: { patroclus: result, calchas: verdict },
    };
  };
}
