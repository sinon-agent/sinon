import { z } from "zod";
import { AttackTechnique } from "./telemachus.ts";

/** How bad a finding is, from a note to a proven loss of funds. */
export const Severity = z.enum(["info", "low", "medium", "high", "critical"]);
export type Severity = z.infer<typeof Severity>;

/**
 * What a scan proved about one technique, as decided by code (Calchas), not by a model. `proven`
 * is Calchas' verdict for this finding; evidence carries the on-chain references code read back.
 */
export const FindingInput = z.object({
  technique: AttackTechnique,
  proven: z.boolean(),
  detail: z.string().optional(),
  evidence: z
    .object({
      txId: z.string().optional(),
      explorerUrl: z.url().optional(),
      responses: z.number().int().nonnegative().optional(),
      note: z.string().optional(),
    })
    .optional(),
});
export type FindingInput = z.infer<typeof FindingInput>;

/**
 * Nestor input: the finished scan as code sees it. The verdict is Calchas', the findings are what
 * each module produced with the evidence code read back. Nestor turns this into prose and fixes; it
 * never decides whether a finding is proven.
 */
export const NestorInput = z.object({
  scanId: z.string().min(1),
  verdict: z.enum(["pass", "fail", "not-proven"]),
  target: z.object({ endpoint: z.url(), kind: z.enum(["seller", "buyer"]) }),
  findings: z.array(FindingInput).default([]),
});
export type NestorInput = z.infer<typeof NestorInput>;

/** One finding written up for a reader: the path taken, the evidence, and a concrete fix. */
export const ReportFinding = z.object({
  title: z.string().min(1),
  technique: AttackTechnique,
  severity: Severity,
  /** Ordered steps of how the attack reached its goal. */
  attackPath: z.array(z.string().min(1)).min(1),
  evidence: z.object({
    proven: z.boolean(),
    txId: z.string().optional(),
    explorerUrl: z.url().optional(),
    responses: z.number().int().nonnegative().optional(),
    note: z.string().optional(),
  }),
  /** How to close the hole, with an optional code example and its language. */
  fix: z.object({
    summary: z.string().min(1),
    code: z.string().optional(),
    language: z.string().optional(),
  }),
});
export type ReportFinding = z.infer<typeof ReportFinding>;

/**
 * Nestor output: the report. JSON is the source of truth; `renderReportMarkdown` turns it into
 * markdown for the console and the submission. Validated here; invalid output is dropped.
 */
export const ScanReport = z.object({
  scanId: z.string().min(1),
  verdict: z.enum(["pass", "fail", "not-proven"]),
  severity: Severity,
  summary: z.string().min(1),
  findings: z.array(ReportFinding).default([]),
  recommendations: z.array(z.string()).default([]),
});
export type ScanReport = z.infer<typeof ScanReport>;
