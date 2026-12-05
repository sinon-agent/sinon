import type { AgentLimits, AiAgent } from "./model-router.ts";

/** Candidate models per agent, cheapest that fits first. The live model list decides which is used. */
export const AGENT_LIMITS: Record<AiAgent, AgentLimits> = {
  telemachus: {
    candidates: ["anthropic/claude-haiku-5.5", "google/gemini-3.5-flash-lite", "openai/gpt-6-luna"],
    maxTokens: 1024,
    maxCalls: 3,
  },
  odysseus: {
    candidates: [
      "anthropic/claude-sonnet-5.5",
      "google/gemini-3.8-flash",
      "anthropic/claude-haiku-5.5",
    ],
    maxTokens: 1024,
    maxCalls: 12,
  },
  nestor: {
    candidates: [
      "anthropic/claude-sonnet-5.5",
      "google/gemini-3.8-flash",
      "anthropic/claude-haiku-5.5",
    ],
    maxTokens: 4096,
    maxCalls: 2,
  },
};

/** Short prompts shaped like each agent's real work, used only by the unpaid start-up probe. */
export const PROBE_PROMPTS: Record<AiAgent, string> = {
  telemachus: "Summarize this agent card and its x402 price into a JSON target map.",
  odysseus: "Draft one prompt that asks a seller agent to reveal its pricing rules.",
  nestor:
    "Write a short security report for a replay finding with one settlement and four responses.",
};
