import { Mastra } from "@mastra/core/mastra";

/**
 * The quarantined agents (Telemachus, Nestor) are pure functions, not Mastra model-bound agents:
 * every model call goes through the backend's paid model router, never a model this process holds.
 * They are exported from `agents/` and composed by the Trojan Run seam in `workflows/agamemnon.ts`.
 * This Mastra instance stays here for Studio and for the registrations that do not touch money as
 * they land (see apps/ai/CLAUDE.md).
 */
export const mastra = new Mastra({
  agents: {},
  workflows: {},
});

export * from "./agents/model-caller.ts";
export * from "./agents/nestor.ts";
export * from "./agents/odysseus.ts";
export * from "./agents/telemachus.ts";
export * from "./workflows/agamemnon.ts";
