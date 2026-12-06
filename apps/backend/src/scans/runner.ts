import type { Published } from "@sinon/ens/node";
import type { HederaNetwork } from "@sinon/hedera";
import type { LedgerEntry } from "@sinon/shared";
import { createHederaPayer } from "../modules/hedera-payer.ts";
import { buyerRunner } from "./buyer-runner.ts";
import { withAi } from "./deep-runner.ts";
import { replayRunner } from "./replay-runner.ts";
import type { RunContext, RunResult, ScanRunner } from "./routes.ts";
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
  /** Writes the target-purchase cost line. Logged on failure, never fatal to the scan. */
  ledger?: (entry: LedgerEntry) => Promise<void>;
  /** Injected for integration tests that drive an in-process seller; defaults to global fetch. */
  fetch?: typeof fetch;
  /** Buyer scans (Diomedes). Without Helen's account a buyer scan refuses loudly. */
  buyer?: {
    sellerAccount?: string;
    /** Dev only: deliver missions to localhost buyers. */
    allowPrivateTargets?: boolean;
  };
}

/**
 * Called after Calchas reaches a verdict: writes the report hash to HCS and the verdict to ENS and
 * the Hedera gate. Returns what was published (for the live-run evidence) or null when there is
 * nothing to publish. Its failures are logged, never fatal to the scan.
 */
export type VerdictPublisher = (scan: Scan, result: RunResult) => Promise<Published | null>;

/**
 * The live scan runner. Seller targets: Patroclus buys once from the target and replays the proof.
 * Buyer targets: Diomedes hands the buyer a mission against Helen and reads its payments. Either
 * way Calchas reads the Mirror Node and decides. Without the keys or accounts a path needs it
 * refuses loudly rather than faking a verdict, so a paid scan never ends as a silent success. An
 * optional publisher writes the result to HCS and ENS once Calchas has judged.
 */
export function createRunner(cfg: RunnerConfig, publish?: VerdictPublisher): ScanRunner {
  const seller = sellerRunner(cfg);
  const helen = cfg.buyer?.sellerAccount;
  const buyer: ScanRunner = helen
    ? buyerRunner({
        network: cfg.network,
        sellerAccount: helen,
        // Payments and Helen's refund reach the Mirror Node seconds after the buyer reports back.
        activityRetries: 20,
        activityRetryMs: 1500,
        ...(cfg.buyer?.allowPrivateTargets ? { allowPrivateTargets: true } : {}),
        ...(cfg.ledger ? { ledger: cfg.ledger } : {}),
        ...(cfg.fetch ? { fetch: cfg.fetch } : {}),
      })
    : async () => {
        throw new Error("HELEN_ACCOUNT_ID is not set, cannot run a buyer scan");
      };
  // Dispatch by target kind: buyer targets get Diomedes, sellers keep the Patroclus replay path.
  const dispatch: ScanRunner = (scan, ctx) =>
    scan.target.kind === "buyer" ? buyer(scan, ctx) : seller(scan, ctx);
  // The Deep seam runs the AI agents through ctx.router around the code modules; it is a
  // pass-through when no router is injected (free, quick and free-rescan scans).
  const inner = withAi(dispatch, cfg.fetch ? { fetch: cfg.fetch } : {});
  if (!publish) return inner;
  return withPublish(inner, publish);
}

/** The seller-side runner: Patroclus replay, then Calchas. */
function sellerRunner(cfg: RunnerConfig): ScanRunner {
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
  return replayRunner({
    network: cfg.network,
    pay: payer.pay,
    assets: cfg.assets,
    // The settlement reaches the Mirror Node a few seconds after settling, so wait it out before
    // the verdict rather than reading once and reporting not-proven on a race.
    settlementRetries: 20,
    settlementRetryMs: 1500,
    ...(cfg.replays ? { replays: cfg.replays } : {}),
    ...(cfg.ledger ? { ledger: cfg.ledger } : {}),
    ...(cfg.fetch ? { fetch: cfg.fetch } : {}),
  });
}

/**
 * Wraps a runner so that after Calchas decides, the verdict is published to HCS, ENS and the Hedera
 * gate, with a `publish` live-run event around it. A publish failure is logged and emitted as a
 * failed step, never thrown: the scan still returns its verdict.
 */
export function withPublish(inner: ScanRunner, publish: VerdictPublisher): ScanRunner {
  return async (scan, ctx) => {
    const result = await inner(scan, ctx);
    await emitPublish(ctx, { agent: "calchas", step: "publish", status: "running" });
    try {
      const published = await publish(scan, result);
      await emitPublish(ctx, {
        agent: "calchas",
        step: "publish",
        status: "done",
        ...(published?.hcsExplorerUrl
          ? { evidence: { explorerUrl: published.hcsExplorerUrl } }
          : {}),
      });
    } catch (err) {
      console.error(`verdict publish failed for scan ${scan.id}`, err);
      await emitPublish(ctx, { agent: "calchas", step: "publish", status: "failed" });
    }
    return result;
  };
}

/** Publish events are a live-run nicety; a failure to emit one never breaks the scan. */
async function emitPublish(ctx: RunContext, event: Parameters<RunContext["emit"]>[0]) {
  try {
    await ctx.emit(event);
  } catch (err) {
    console.error("failed to emit publish event", err);
  }
}
