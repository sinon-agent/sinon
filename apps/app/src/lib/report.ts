// The report a finished replay scan carries (apps/backend scans/replay-runner): what Patroclus paid
// and sent, and what Calchas read back from the Mirror Node. Read defensively: anything that does
// not have this shape is shown as unread, never guessed at.

export type AttemptKind = "purchase" | "sequential" | "parallel" | "replay-path";

export interface Paid {
  network: string;
  asset: string;
  amount: string;
  payTo: string;
}

export interface ReplayReport {
  patroclus: {
    paid: Paid;
    attempts: { kind: AttemptKind; status: number }[];
    responses: number;
    startedAt: string;
  };
  calchas: {
    verdict: "pass" | "fail" | "not-proven";
    responses: number;
    /** Null when the Mirror Node could not be read. */
    settlements: number | null;
    finding: "replay:critical" | "replay:none" | "replay:inconclusive";
    evidence: {
      summary: string;
      explorerUrl?: string;
      settlementTxIds: string[];
      paid: Paid;
    };
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function readReplayReport(report: unknown): ReplayReport | null {
  if (!isObj(report) || !isObj(report.patroclus) || !isObj(report.calchas)) return null;
  const { patroclus: p, calchas: c } = report;
  if (!isObj(p.paid) || !Array.isArray(p.attempts) || typeof p.responses !== "number") return null;
  if (typeof c.verdict !== "string" || typeof c.responses !== "number") return null;
  if (!isObj(c.evidence) || !Array.isArray(c.evidence.settlementTxIds)) return null;
  return report as unknown as ReplayReport;
}

/** The attempts in plain words, in the order Patroclus sends them. */
export const ATTEMPT: Record<AttemptKind, string> = {
  purchase: "Bought once",
  sequential: "Replayed the proof, one after another",
  parallel: "Replayed the proof, all at once",
  "replay-path": "Replayed the proof on another path",
};
