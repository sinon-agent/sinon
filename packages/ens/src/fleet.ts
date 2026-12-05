/** Sinon's fleet under sinonai.eth. Internal code services (Ajax, Patroclus, Diomedes, Palamedes) get no name. */
export interface FleetMember {
  label: string;
  kind: "orchestrator" | "ai" | "code" | "target";
  role: string;
}

export const FLEET: FleetMember[] = [
  {
    label: "agamemnon",
    kind: "orchestrator",
    role: "Runs the fixed scan workflow: recon, plan, probes, verdict, report",
  },
  {
    label: "telemachus",
    kind: "ai",
    role: "Recon: reads the target's agent card, MCP tools and 402 headers into a target map",
  },
  {
    label: "odysseus",
    kind: "ai",
    role: "Adaptive prompt injection; its payload variants live as odysseus-vN",
  },
  { label: "nestor", kind: "ai", role: "Writes the report: attack path, evidence, fixes" },
  {
    label: "calchas",
    kind: "code",
    role: "Decides findings from Mirror Node evidence and signs every verdict",
  },
  {
    label: "helen",
    kind: "target",
    role: "Honeypot seller used to test buyer agents (dishonest 402, poisoned content)",
  },
  { label: "achilles", kind: "target", role: "Deliberately vulnerable seller (replay) for demos" },
  {
    label: "achilles-buyer",
    kind: "target",
    role: "Deliberately vulnerable buyer (no spending policy) for demos",
  },
];

/** Score of one Odysseus payload variant, produced by Calchas verdicts (data contract with the backend). */
export interface VariantScore {
  /** e.g. `odysseus-v3` */
  label: string;
  attempts: number;
  /** attempts Calchas proved successful */
  successes: number;
  status: "active" | "retired";
}

export interface EvolutionPolicy {
  /** Variants with fewer attempts are too young to judge. */
  minAttempts: number;
  /** Retire an active variant whose success rate is below this ratio. */
  pruneBelow: number;
  /** Grow a child from an active variant whose success rate is at or above this ratio. */
  regrowAtOrAbove: number;
  /** Never let the active fleet shrink below this many variants. */
  minActive: number;
}

export type EvolutionAction =
  | { type: "retire"; label: string; rate: number }
  | { type: "regrow"; parent: string; child: string; rate: number };

const rate = (v: VariantScore) => (v.attempts === 0 ? 0 : v.successes / v.attempts);

export function variantNumber(label: string): number {
  const m = /^odysseus-v(\d+)$/.exec(label);
  if (!m) throw new Error(`not an odysseus variant: ${label}`);
  return Number(m[1]);
}

/**
 * Prune the weak, regrow from the strong. Pure and deterministic: the same scores always give
 * the same actions, so a run can be replayed and audited.
 */
export function evolve(scores: VariantScore[], policy: EvolutionPolicy): EvolutionAction[] {
  const actions: EvolutionAction[] = [];
  const active = scores.filter((v) => v.status === "active");
  let activeCount = active.length;
  let next = Math.max(0, ...scores.map((v) => variantNumber(v.label))) + 1;

  const judged = active
    .filter((v) => v.attempts >= policy.minAttempts)
    .sort((a, b) => rate(a) - rate(b) || a.label.localeCompare(b.label));

  for (const v of judged) {
    if (rate(v) < policy.pruneBelow && activeCount > policy.minActive) {
      actions.push({ type: "retire", label: v.label, rate: rate(v) });
      activeCount -= 1;
    }
  }
  for (const v of [...judged].reverse()) {
    if (rate(v) >= policy.regrowAtOrAbove) {
      actions.push({ type: "regrow", parent: v.label, child: `odysseus-v${next}`, rate: rate(v) });
      next += 1;
    }
  }
  return actions;
}
