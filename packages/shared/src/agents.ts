import { z } from "zod";

/** Every component that can emit a scan event. See docs/design (section 5). */
export const AgentName = z.enum([
  "agamemnon", // orchestrator, fixed workflow (code)
  "telemachus", // recon (AI)
  "odysseus", // prompt injection (AI)
  "nestor", // report (AI)
  "ajax", // consent, payment, scope (code)
  "patroclus", // replay and race (code)
  "diomedes", // overpayment via the honeypot (code)
  "calchas", // verdict from Mirror Node, the only one that may call a finding proven (code)
  "palamedes", // pricing, budget, ledger, bridge (code)
]);
export type AgentName = z.infer<typeof AgentName>;

/** Agents that call a paid model. Everything else must never reach the model router. */
export const AI_AGENTS = [
  "telemachus",
  "odysseus",
  "nestor",
] as const satisfies readonly AgentName[];

export const Package = z.enum([
  "recon",
  "quick",
  "deep",
  "premium-report",
  "rescan-free",
  "rescan-full",
]);
export type Package = z.infer<typeof Package>;

/** Packages that may spend on paid inference. Free paths never touch agent402. */
export const AI_PACKAGES = [
  "deep",
  "premium-report",
  "rescan-full",
] as const satisfies readonly Package[];
