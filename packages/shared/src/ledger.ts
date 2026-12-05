import { z } from "zod";
import { AgentName } from "./agents.ts";
import { AtomicAmount, Lane, Network } from "./money.ts";

/** One HCS message on the sinon-ledger topic. */
export const LedgerEntry = z.object({
  v: z.literal(1),
  type: z.enum(["revenue", "cost", "refund", "sweep", "rebalance", "capital", "mode"]),
  lane: Lane,
  network: Network,
  txId: z.string().optional(),
  explorerUrl: z.url().optional(),
  asset: z.string().optional(),
  amount: AtomicAmount.optional(),
  counterparty: z
    .object({ account: z.string(), ens: z.string().optional(), team: z.string().optional() })
    .optional(),
  purpose: z.string(),
  scanId: z.string().optional(),
  agent: AgentName.optional(),
  model: z.string().optional(),
  quotedAmount: AtomicAmount.optional(),
  mode: z.enum(["normal", "hemat", "shutdown"]).optional(),
  ts: z.iso.datetime(),
});
export type LedgerEntry = z.infer<typeof LedgerEntry>;
