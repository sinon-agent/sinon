import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { STEPS, type Step } from "./constants.ts";
import type { RebalanceQuote } from "./quote.ts";

export interface RebalanceState {
  id: string;
  step: Step;
  amountIn: string;
  quote?: Omit<RebalanceQuote, "amountIn" | "swapOut" | "lzFeeTinybar" | "acrossOut"> & {
    swapOut: string;
    lzFeeTinybar: string;
    acrossOut: string;
  };
  txs: Partial<Record<"swap" | "send" | "across", string>>;
  stepStartedAt: string;
  error?: string;
}

/** One function per money-moving step. Each returns the tx id it produced. */
export interface RebalanceExecutor {
  quote(amountIn: bigint): Promise<RebalanceQuote>;
  swap(state: RebalanceState): Promise<string>;
  send(state: RebalanceState): Promise<string>;
  /** Resolves when the USDT0 has arrived on Arbitrum. */
  waitArrival(state: RebalanceState): Promise<void>;
  across(state: RebalanceState): Promise<string>;
}

export const STUCK_AFTER_MS = 15 * 60 * 1000;

export class RebalanceStore {
  private readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  load(): RebalanceState | null {
    return existsSync(this.path)
      ? (JSON.parse(readFileSync(this.path, "utf8")) as RebalanceState)
      : null;
  }

  /** Atomic write so a crash mid-save never leaves a half-written state. */
  save(state: RebalanceState): void {
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
    renameSync(tmp, this.path);
  }
}

/** Starts a new rebalance. Refuses while another one is unfinished: one bridge at a time. */
export function lock(store: RebalanceStore, amountIn: bigint, now = new Date()): RebalanceState {
  const current = store.load();
  if (current && current.step !== "DONE") {
    throw new Error(`rebalance ${current.id} is still at ${current.step}; resume it instead`);
  }
  const state: RebalanceState = {
    id: `rb_${now.getTime()}`,
    step: "QUOTE",
    amountIn: amountIn.toString(),
    txs: {},
    stepStartedAt: now.toISOString(),
  };
  store.save(state);
  return state;
}

export function isStuck(state: RebalanceState, now = new Date()): boolean {
  return (
    state.step !== "DONE" &&
    now.getTime() - new Date(state.stepStartedAt).getTime() > STUCK_AFTER_MS
  );
}

const nextStep = (step: Step): Step =>
  STEPS[Math.min(STEPS.indexOf(step) + 1, STEPS.length - 1)] as Step;

/**
 * Runs the remaining steps, saving after each. A step that already recorded its tx is never run
 * again, so a restart resumes where it stopped without sending twice.
 */
export async function resume(
  store: RebalanceStore,
  exec: RebalanceExecutor,
  onStep: (state: RebalanceState) => void = () => {},
): Promise<RebalanceState> {
  let state = store.load();
  if (!state) throw new Error("no rebalance to resume");
  const advance = (patch: Partial<RebalanceState>) => {
    state = {
      ...(state as RebalanceState),
      ...patch,
      step: nextStep((state as RebalanceState).step),
      stepStartedAt: new Date().toISOString(),
      error: undefined,
    };
    store.save(state);
    onStep(state);
  };
  try {
    while (state.step !== "DONE") {
      switch (state.step) {
        case "LOCK":
          advance({});
          break;
        case "QUOTE": {
          // The amount is already saved as a string; bigints never go into the JSON state.
          const {
            amountIn: _,
            swapOut,
            lzFeeTinybar,
            acrossOut,
            ...rest
          } = await exec.quote(BigInt(state.amountIn));
          advance({
            quote: {
              ...rest,
              swapOut: swapOut.toString(),
              lzFeeTinybar: lzFeeTinybar.toString(),
              acrossOut: acrossOut.toString(),
            },
          });
          break;
        }
        case "SWAP":
          advance({ txs: { ...state.txs, swap: state.txs.swap ?? (await exec.swap(state)) } });
          break;
        case "SEND":
          advance({ txs: { ...state.txs, send: state.txs.send ?? (await exec.send(state)) } });
          break;
        case "WAIT":
          await exec.waitArrival(state);
          advance({});
          break;
        case "ACROSS":
          advance({
            txs: { ...state.txs, across: state.txs.across ?? (await exec.across(state)) },
          });
          break;
      }
    }
  } catch (error) {
    state = { ...state, error: error instanceof Error ? error.message : String(error) };
    store.save(state);
    throw error;
  }
  return state;
}
