import type { HederaNetwork } from "@sinon/hedera";
import { createHederaPayer } from "../modules/hedera-payer.ts";
import { replayRunner } from "./replay-runner.ts";
import type { RunResult, ScanRunner } from "./routes.ts";
import type { Scan } from "./store.ts";

export interface RunnerConfig {
  network: HederaNetwork;
  /** Hedera test buyer that funds the one legitimate purchase. Missing => paid scans refuse. */
  accountId?: string;
  privateKey?: string;
  /** Asset ids the buyer will pay, in order of preference. */
  assets: string[];
  /** Emergency cap on a single test purchase, atomic units, applied to each asset. */
  maxPerPayment: string;
  /** Sequential and parallel replays each. */
  replays?: number;
  /** Injected for integration tests that drive an in-process seller; defaults to global fetch. */
  fetch?: typeof fetch;
}

/** Called after Calchas reaches a verdict. Its failures are logged, never fatal to the scan. */
export type VerdictPublisher = (scan: Scan, result: RunResult) => Promise<void>;

/**
 * The live scan runner: Patroclus buys once from the target and replays the proof, Calchas reads
 * the Mirror Node and decides. Without the test buyer keys it refuses loudly rather than faking a
 * verdict, so a paid scan never ends as a silent success. An optional publisher writes the result
 * to HCS and ENS once Calchas has judged.
 */
export function createRunner(cfg: RunnerConfig, publish?: VerdictPublisher): ScanRunner {
  if (!cfg.accountId || !cfg.privateKey) {
    return async () => {
      throw new Error(
        "PATROCLUS_ACCOUNT_ID and PATROCLUS_PRIVATE_KEY are not set, cannot run a paid scan",
      );
    };
  }

  const payer = createHederaPayer({
    accountId: cfg.accountId,
    privateKey: cfg.privateKey,
    network: cfg.network,
    spendControls: cfg.assets.map((asset) => ({
      network: cfg.network,
      asset,
      maxAmountPerPayment: cfg.maxPerPayment,
    })),
  });
  const inner = replayRunner({
    network: cfg.network,
    pay: payer.pay,
    assets: cfg.assets,
    // The settlement reaches the Mirror Node a few seconds after settling, so wait it out before
    // the verdict rather than reading once and reporting not-proven on a race.
    settlementRetries: 20,
    settlementRetryMs: 1500,
    ...(cfg.replays ? { replays: cfg.replays } : {}),
    ...(cfg.fetch ? { fetch: cfg.fetch } : {}),
  });

  if (!publish) return inner;
  return async (scan, ctx) => {
    const result = await inner(scan, ctx);
    try {
      await publish(scan, result);
    } catch (err) {
      console.error(`verdict publish failed for scan ${scan.id}`, err);
    }
    return result;
  };
}
