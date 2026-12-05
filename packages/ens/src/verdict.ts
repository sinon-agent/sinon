import { z } from "zod";

/** Text records Sinon writes on a verdict subname. Calchas can write these keys only. */
export const VERDICT_KEYS = [
  "sinon:status",
  "sinon:lastScan",
  "sinon:expires",
  "sinon:findings",
  "sinon:reportHash",
  "sinon:hcsTopic",
  "sinon:target",
] as const;
export type VerdictKey = (typeof VERDICT_KEYS)[number];

export const Verdict = z.object({
  status: z.enum(["pass", "fail", "inconclusive", "expired"]),
  lastScan: z.iso.datetime(),
  expires: z.iso.datetime(),
  /** e.g. `replay:critical,overpay:none,injection:low` */
  findings: z.string(),
  reportHash: z.string(),
  hcsTopic: z.string().regex(/^0\.0\.\d+$/),
  target: z.string(),
});
export type Verdict = z.infer<typeof Verdict>;

const FIELD: Record<VerdictKey, keyof Verdict> = {
  "sinon:status": "status",
  "sinon:lastScan": "lastScan",
  "sinon:expires": "expires",
  "sinon:findings": "findings",
  "sinon:reportHash": "reportHash",
  "sinon:hcsTopic": "hcsTopic",
  "sinon:target": "target",
};

export function verdictToTexts(verdict: Verdict): { key: VerdictKey; value: string }[] {
  const v = Verdict.parse(verdict);
  return VERDICT_KEYS.map((key) => ({ key, value: v[FIELD[key]] }));
}

/** Null when any record is missing or invalid: an unread verdict is never shown as pass. */
export function textsToVerdict(texts: Partial<Record<VerdictKey, string | null>>): Verdict | null {
  const raw = Object.fromEntries(VERDICT_KEYS.map((k) => [FIELD[k], texts[k] ?? undefined]));
  const parsed = Verdict.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** A verdict past its expiry reads as expired, whatever was written. */
export function effectiveStatus(verdict: Verdict, now = new Date()): Verdict["status"] {
  return new Date(verdict.expires) < now ? "expired" : verdict.status;
}
