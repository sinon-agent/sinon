import { Mastra } from "@mastra/core/mastra";

// Agents and the Trojan Run workflow are registered here as they land (see apps/ai/CLAUDE.md).
export const mastra = new Mastra({
  agents: {},
  workflows: {},
});
