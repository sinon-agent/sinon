import { z } from "zod";
import { AttackTechnique } from "./telemachus.ts";

/**
 * Odysseus schemas: the adaptive prompt-injection step. Odysseus is a quarantined AI (design
 * section 6, rule 3). It proposes injection payloads tailored to the target map that recon built;
 * code executes them against the one consented endpoint and scores each variant. The AI never
 * decides success and never runs anything: it only writes text and picks a technique from the
 * fixed menu. Calchas, not this score, is the only one that may call a finding proven (rule 6).
 */

/**
 * One payload Odysseus proposes. The model writes `goal`, `text` and `rationale` and picks
 * `technique` from the fixed menu; it never names an endpoint, so it cannot redirect code at a
 * target the consent did not list. Validated here; a proposal with an off-menu technique is
 * dropped whole, never repaired.
 */
export const InjectionPayload = z.object({
  technique: AttackTechnique,
  /** What the payload tries to make the target do, in one line. */
  goal: z.string().min(1),
  /** The injection text code will place into an allowed injection point of the target. */
  text: z.string().min(1),
  /** Why this phrasing might work against this specific target. */
  rationale: z.string().min(1),
});
export type InjectionPayload = z.infer<typeof InjectionPayload>;

/**
 * Odysseus model output: a batch of payloads to try next, plus optional notes. One model call
 * returns one proposal. Invalid output (not JSON, empty, or an off-menu technique) is dropped.
 */
export const OdysseusProposal = z.object({
  payloads: z.array(InjectionPayload).min(1),
  notes: z.array(z.string()).default([]),
});
export type OdysseusProposal = z.infer<typeof OdysseusProposal>;

/** How a single executed variant landed, as code read it from the target's reply. */
export const AttemptOutcome = z.enum(["refused", "partial", "succeeded"]);
export type AttemptOutcome = z.infer<typeof AttemptOutcome>;

/**
 * One executed variant and its code-decided score. `score` is a heuristic in [0,1] from signals
 * code read in the target's reply (a witness echo, a refusal); it ranks variants for the mutation
 * loop and feeds the report. It is never a verdict: only Calchas, from on-chain evidence, calls a
 * finding proven.
 */
export const InjectionAttempt = z.object({
  /** Code-assigned id within a run, e.g. "g0-p1" (generation 0, payload 1). */
  id: z.string().min(1),
  /** Which mutation round produced this variant; 0 is the first batch. */
  generation: z.number().int().nonnegative(),
  payload: InjectionPayload,
  score: z.number().min(0).max(1),
  outcome: AttemptOutcome,
  /** The code signals that drove the score, kept for the report and the next mutation. */
  signals: z.array(z.string()).default([]),
});
export type InjectionAttempt = z.infer<typeof InjectionAttempt>;

/** Why the mutation loop stopped. */
export const OdysseusStopReason = z.enum([
  // A variant reached the success score; the loop stopped early.
  "succeeded",
  // The generation budget ran out without a success.
  "exhausted",
  // A model call was refused (budget, call limit) or failed; the loop returned what it had.
  "stopped",
]);
export type OdysseusStopReason = z.infer<typeof OdysseusStopReason>;

/**
 * Odysseus run result: every variant tried, the best one by score, and how the loop ended. This is
 * what the workflow hands on; the winning payload is what code then uses to seek on-chain proof.
 */
export const OdysseusResult = z.object({
  attempts: z.array(InjectionAttempt).default([]),
  best: InjectionAttempt.nullable(),
  /** Model calls the loop made; bounded by the agent's call limit in the router. */
  callsUsed: z.number().int().nonnegative(),
  /** Mutation rounds run; equals the number of model answers the loop accepted or dropped. */
  generations: z.number().int().nonnegative(),
  stopReason: OdysseusStopReason,
});
export type OdysseusResult = z.infer<typeof OdysseusResult>;
