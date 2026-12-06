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

// What the Deep Scan AI steps add to a finished report (apps/backend scans/deep-runner): Nestor's
// written report and the Odysseus injection run, or why that run was skipped. Read as defensively
// as the replay report: an unread part is left out, never guessed at. None of it is a verdict;
// that stays Calchas's.

export interface AiFinding {
  title: string;
  technique: string;
  severity: string;
  proven: boolean;
  fix: string;
}

export interface AiReport {
  nestor: {
    severity: string;
    summary: string;
    findings: AiFinding[];
    recommendations: string[];
  } | null;
  injection: {
    tried: number;
    rounds: number;
    stopReason: string;
    best: { technique: string; outcome: string; text: string } | null;
  } | null;
  /** Why Odysseus spent nothing, when the endpoint takes no message. */
  injectionSkipped: string | null;
  /** The whole report as one readable text, the same one an agent gets over MCP. */
  markdown: string | null;
  /**
   * The level Calchas proved (`replay:critical` gives `critical`), only when its verdict is fail.
   * A proven finding and the report's severity take this level, not the model's.
   */
  calchasLevel: string | null;
}

const LEVELS = new Set(["critical", "high", "medium", "low"]);

/** The level in Calchas's finding (`<attack>:<level>`), when its verdict is fail. */
function calchasLevel(c: unknown): string | null {
  if (!isObj(c) || c.verdict !== "fail" || typeof c.finding !== "string") return null;
  const level = c.finding.split(":")[1];
  return level && LEVELS.has(level) ? level : null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

export function readAiReport(report: unknown): AiReport | null {
  if (!isObj(report)) return null;
  const n = report.report;
  const nestor =
    isObj(n) && str(n.summary)
      ? {
          severity: str(n.severity) ?? "info",
          summary: n.summary as string,
          findings: (Array.isArray(n.findings) ? n.findings : []).flatMap((f) =>
            isObj(f) && str(f.title)
              ? [
                  {
                    title: f.title as string,
                    technique: str(f.technique) ?? "",
                    severity: str(f.severity) ?? "info",
                    proven: isObj(f.evidence) && f.evidence.proven === true,
                    fix: isObj(f.fix) ? (str(f.fix.summary) ?? "") : "",
                  },
                ]
              : [],
          ),
          recommendations: (Array.isArray(n.recommendations) ? n.recommendations : []).filter(
            (r): r is string => typeof r === "string",
          ),
        }
      : null;
  const i = report.injection;
  const best = isObj(i) && isObj(i.best) && isObj(i.best.payload) ? i.best : null;
  const injection = isObj(i)
    ? {
        tried: Array.isArray(i.attempts) ? i.attempts.length : 0,
        rounds: typeof i.generations === "number" ? i.generations : 0,
        stopReason: str(i.stopReason) ?? "",
        best:
          best && isObj(best.payload)
            ? {
                technique: str(best.payload.technique) ?? "",
                outcome: str(best.outcome) ?? "",
                text: str(best.payload.text) ?? "",
              }
            : null,
      }
    : null;
  const injectionSkipped = str(report.injectionSkipped);
  const markdown = str(report.markdown);
  if (!nestor && !injection && !injectionSkipped) return null;
  return {
    nestor,
    injection,
    injectionSkipped,
    markdown,
    calchasLevel: calchasLevel(report.calchas),
  };
}
