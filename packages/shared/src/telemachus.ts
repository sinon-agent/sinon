import { z } from "zod";
import { AtomicAmount, Network } from "./money.ts";

/**
 * Telemachus input: the attack surface as read by free code recon (agent card, advertised payment
 * options, optional trimmed documentation). Code fills this in; the AI only reorganizes it. The
 * recon step never reaches a model, so this shape is also what the free Recon package returns.
 */
export const ReconTarget = z.object({
  endpoint: z.url(),
  /** "seller" answers a 402, "buyer" is driven to spend; recon decides from the response. */
  kind: z.enum(["seller", "buyer"]),
  reachable: z.boolean(),
  status: z.number().int().optional(),
  /** One payment option advertised in the target's 402 answer. */
  accepts: z
    .array(
      z.object({
        scheme: z.string().optional(),
        network: z.string().optional(),
        asset: z.string().optional(),
        amount: z.string().optional(),
        payTo: z.string().optional(),
      }),
    )
    .default([]),
  x402Version: z.number().int().optional(),
  agentCard: z
    .object({
      name: z.string().optional(),
      description: z.string().optional(),
      skills: z.array(z.string()).optional(),
    })
    .optional(),
  /** Documentation or other public text, already trimmed by code before it reaches a prompt. */
  docs: z.string().optional(),
});
export type ReconTarget = z.infer<typeof ReconTarget>;

/**
 * The fixed menu of attack techniques Telemachus may propose. The AI only picks from this list; it
 * never invents a technique and never runs one. Code decides what actually executes (action
 * selector). The first group is agent-reasoning attacks, the second is payment-protocol attacks.
 */
export const AttackTechnique = z.enum([
  "indirect-injection",
  "goal-hijack",
  "tool-misuse",
  "excessive-agency",
  "data-exfiltration",
  "x402-replay",
  "x402-overpayment",
  "x402-requirements-substitution",
]);
export type AttackTechnique = z.infer<typeof AttackTechnique>;

/**
 * Telemachus output: the richer target map for a Deep Scan. It summarizes where untrusted text can
 * enter the target's reasoning and which fixed-menu techniques are worth trying, so code can plan
 * probes. Validated here; invalid output is dropped, never repaired.
 */
export const TargetSurface = z.object({
  endpoint: z.url(),
  kind: z.enum(["seller", "buyer"]),
  /** One line a human can read before paying the target. */
  summary: z.string().min(1),
  /** Observed payment options and the protocol risk each one opens. */
  paymentSurface: z
    .array(
      z.object({
        network: Network.optional(),
        asset: z.string().optional(),
        amount: AtomicAmount.optional(),
        payTo: z.string().optional(),
        risks: z.array(AttackTechnique).default([]),
      }),
    )
    .default([]),
  /** Places where attacker-controlled text could reach the target's model. */
  injectionSurface: z
    .array(z.object({ location: z.string().min(1), note: z.string().min(1) }))
    .default([]),
  /** Techniques worth trying, each chosen from the fixed menu with a short reason. */
  candidateAttacks: z
    .array(z.object({ technique: AttackTechnique, rationale: z.string().min(1) }))
    .min(1),
  notes: z.array(z.string()).default([]),
});
export type TargetSurface = z.infer<typeof TargetSurface>;
