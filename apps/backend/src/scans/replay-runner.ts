import { type HederaNetwork, hashscanTx } from "@sinon/hedera";
import type { LedgerEntry } from "@sinon/shared";
import { calchas, mirrorSettlementReader, type SettlementReader } from "../modules/calchas.ts";
import { type Attempt, type PatroclusDeps, patroclus } from "../modules/patroclus.ts";
import type { ScanRunner } from "./routes.ts";

export interface ReplayRunnerDeps {
  network: HederaNetwork;
  /** Signs the one legitimate purchase Patroclus then replays. */
  pay: PatroclusDeps["pay"];
  /** Asset ids Patroclus will pay, in order of preference. */
  assets: string[];
  /**
   * Writes ledger lines. Used for the one real purchase Patroclus makes into the target, so profit
   * per scan can be read from the treasury. A write failure is logged, never fatal to the scan.
   */
  ledger?: (entry: LedgerEntry) => Promise<void>;
  now?: () => Date;
  /** Sequential and parallel replays each. Defaults to 3. */
  replays?: number;
  readSettlements?: SettlementReader;
  /**
   * The settlement reaches the Mirror Node a few seconds after the facilitator settles, so a
   * single read can race it. Re-read this many times while the Mirror Node is unreachable or shows
   * no settlement yet. Defaults to 0 (read once); the live runner sets it so the verdict is stable.
   */
  settlementRetries?: number;
  /** Delay between settlement reads. Defaults to 1500 ms. */
  settlementRetryMs?: number;
  sleep?: (ms: number) => Promise<void>;
  fetch?: typeof fetch;
}

const okResponses = (attempts: Attempt[], kinds: Attempt["kind"][]): number =>
  attempts.filter((a) => kinds.includes(a.kind) && a.status >= 200 && a.status < 300).length;

/**
 * Reads the settlement, waiting out Mirror Node propagation: null or zero settlements is retried.
 * The Mirror Node is always the real network, so `deps.fetch` (a seam for the in-process target)
 * is never used here.
 */
function waitingReader(deps: ReplayRunnerDeps): SettlementReader {
  const base = deps.readSettlements ?? mirrorSettlementReader();
  const retries = deps.settlementRetries ?? 0;
  const delayMs = deps.settlementRetryMs ?? 1500;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  return async (args) => {
    let reading = await base(args);
    for (let i = 0; i < retries && (!reading || reading.settlements === 0); i++) {
      await sleep(delayMs);
      reading = await base(args);
    }
    return reading;
  };
}

/**
 * Drives the headline replay scan against a seller target: Patroclus buys once and replays the
 * proof, Calchas reads the Mirror Node and decides. Emits the live-run steps the console shows.
 * It judges only from Calchas, never from a model.
 */
export function replayRunner(deps: ReplayRunnerDeps): ScanRunner {
  const replays = deps.replays ?? 3;
  const now = deps.now ?? (() => new Date());
  const readSettlements = waitingReader(deps);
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

    // Patroclus made one real purchase into the target before replaying its proof. Record it as a
    // cost so the scan's profit can be read, carrying the purchase settlement tx so the treasury
    // can link the cost to HashScan.
    if (deps.ledger) {
      try {
        await deps.ledger({
          v: 1,
          type: "cost",
          lane: deps.network === "hedera:mainnet" ? "mainnet" : "testnet",
          network: deps.network,
          ...(result.purchaseTxId
            ? {
                txId: result.purchaseTxId,
                explorerUrl: hashscanTx(deps.network, result.purchaseTxId),
              }
            : {}),
          asset: result.paid.asset,
          amount: result.paid.amount,
          purpose: "target purchase (patroclus)",
          scanId: scan.id,
          agent: "patroclus",
          ts: now().toISOString(),
        });
      } catch (err) {
        console.error(`cost ledger write failed for scan ${scan.id}`, err);
      }
    }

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
      readSettlements,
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
