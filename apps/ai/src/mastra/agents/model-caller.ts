import type { AI_AGENTS } from "@sinon/shared";

export type AiAgent = (typeof AI_AGENTS)[number];

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * The one thing a quarantined agent may do: send messages and read back text. It never holds a key,
 * never opens a socket of its own, and never chooses a model. All of that lives behind this
 * function, which the backend fills from its paid model router. Tests pass a fake.
 */
export type ModelCaller = (
  messages: ChatMessage[],
  opts?: { maxTokens?: number },
) => Promise<string>;

/** The slice of the backend paid model router an agent caller needs. Structural, so apps/ai never
 * imports the backend and so cannot reach its keys or network. */
export interface ModelRouterLike {
  complete(req: {
    scanId: string;
    agent: AiAgent;
    messages: ChatMessage[];
    maxTokens?: number;
  }): Promise<{ content: string }>;
}

/**
 * Binds a router to one scan and one agent, so the agent code can only ever spend against the scan
 * it was given. The router enforces budget, picks the model, and refuses a free path; the agent
 * sees nothing but text in and text out.
 */
export function routerCaller(router: ModelRouterLike, scanId: string, agent: AiAgent): ModelCaller {
  return async (messages, opts) => {
    const res = await router.complete({
      scanId,
      agent,
      messages,
      ...(opts?.maxTokens !== undefined ? { maxTokens: opts.maxTokens } : {}),
    });
    return res.content;
  };
}

/**
 * Pulls the first balanced JSON object out of a model answer, tolerating code fences and prose
 * around it. Returns null when there is nothing to parse; the caller then drops the output rather
 * than repairing it.
 */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}
