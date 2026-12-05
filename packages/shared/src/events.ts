import { z } from "zod";
import { AgentName } from "./agents.ts";
import { AtomicAmount, Network } from "./money.ts";

/** One line of the live run, streamed over SSE at GET /v1/scans/:id/events. */
export const ScanEvent = z.object({
  scanId: z.string(),
  agent: AgentName,
  step: z.enum([
    "consent",
    "payment",
    "recon",
    "plan",
    "replay",
    "race",
    "overpay",
    "injection",
    "verdict",
    "report",
    "publish",
  ]),
  status: z.enum(["running", "done", "failed"]),
  target: z.string().optional(),
  evidence: z
    .object({
      txId: z.string().optional(),
      explorerUrl: z.url().optional(),
      responses: z.number().int().nonnegative().optional(),
    })
    .optional(),
  cost: z.object({ amount: AtomicAmount, network: Network }).optional(),
  ts: z.iso.datetime(),
});
export type ScanEvent = z.infer<typeof ScanEvent>;
