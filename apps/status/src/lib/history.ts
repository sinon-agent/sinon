import type { CheckResult } from "./checks";

export interface StatusRun {
  v: 1;
  ts: string;
  results: CheckResult[];
}

export interface Uptime {
  /** One slot per window, oldest first: true up, false down, null no data. */
  bars: (boolean | null)[];
  uptime24h: number | null;
  uptime7d: number | null;
}

const isRun = (x: unknown): x is StatusRun =>
  typeof x === "object" &&
  x !== null &&
  (x as StatusRun).v === 1 &&
  Array.isArray((x as StatusRun).results);

/** Reads status runs from the HCS topic via the Mirror Node, newest first, up to `since`. */
export async function readRuns(
  topicId: string,
  since: Date,
  mirror = "https://testnet.mirrornode.hedera.com",
): Promise<StatusRun[]> {
  const runs: StatusRun[] = [];
  const sinceSec = Math.floor(since.getTime() / 1000);
  let next: string | null =
    `/api/v1/topics/${topicId}/messages?order=desc&limit=100&timestamp=gte:${sinceSec}`;
  while (next) {
    const res = await fetch(`${mirror}${next}`);
    if (!res.ok) break;
    const page = (await res.json()) as {
      messages: { message: string }[];
      links?: { next: string | null };
    };
    for (const m of page.messages) {
      try {
        const parsed = JSON.parse(Buffer.from(m.message, "base64").toString("utf8"));
        if (isRun(parsed)) runs.push(parsed);
      } catch {
        // not a status run
      }
    }
    next = page.links?.next ?? null;
  }
  return runs;
}

/** A slot is down if any run in it saw the service down; up if every run saw it up. */
export function uptimeFor(id: string, runs: StatusRun[], now = new Date(), slots = 48): Uptime {
  const dayMs = 86_400_000;
  const slotMs = dayMs / slots;
  const bars: (boolean | null)[] = Array.from({ length: slots }, () => null);
  let up24 = 0;
  let seen24 = 0;
  let up7 = 0;
  let seen7 = 0;
  for (const run of runs) {
    const r = run.results.find((x) => x.id === id);
    if (!r || r.ok === null) continue;
    const age = now.getTime() - new Date(run.ts).getTime();
    if (age < 0) continue;
    if (age <= 7 * dayMs) {
      seen7 += 1;
      if (r.ok) up7 += 1;
    }
    if (age <= dayMs) {
      seen24 += 1;
      if (r.ok) up24 += 1;
      const slot = slots - 1 - Math.min(slots - 1, Math.floor(age / slotMs));
      if (bars[slot] !== false) bars[slot] = r.ok;
    }
  }
  return {
    bars,
    uptime24h: seen24 ? up24 / seen24 : null,
    uptime7d: seen7 ? up7 / seen7 : null,
  };
}
