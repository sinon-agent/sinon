import { AI_AGENTS, AI_PACKAGES, type LedgerEntry } from "@sinon/shared";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader } from "@x402/core/http";

export type AiAgent = (typeof AI_AGENTS)[number];

export const INFERENCE_NETWORK = "eip155:8453";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompletionRequest {
  scanId: string;
  agent: AiAgent;
  messages: ChatMessage[];
  maxTokens?: number;
}

export interface Completion {
  content: string;
  model: string;
  /** Quoted price in USDC atomic units on Base; "0" for the dev provider. */
  quoted: string;
  txId?: string;
  dev: boolean;
}

/** What the router needs to know about a scan before it may spend on it. */
export interface RouterScan {
  status: string;
  package?: string;
  payment?: { amount: string };
}

export interface AgentLimits {
  /** Tried in order; the first one listed live by the provider is used. */
  candidates: string[];
  maxTokens: number;
  maxCalls: number;
}

export interface RouterConfig {
  /** agent402 metered base first, then fallbacks. Each serves `/chat/completions`. */
  baseUrls: readonly string[];
  agents: Record<AiAgent, AgentLimits>;
  /** Share of the scan payment that inference may use, in basis points. */
  budgetBps: number;
  /** Emergency brakes, USDC atomic units. Not the operational limit: the scan budget is. */
  maxPerCall: bigint;
  maxPerDay: bigint;
  /** OpenAI-compatible dev provider for testnet. Its calls are logged as "dev, not counted". */
  dev?: { url: string; apiKey: string; model: string };
  lane: "testnet" | "mainnet";
}

export interface RouterDeps {
  getScan(scanId: string): Promise<RouterScan | null>;
  /** Signs a payment for the given 402 and returns the PAYMENT-SIGNATURE header value. */
  pay(paymentRequired: ReturnType<typeof decodePaymentRequiredHeader>): Promise<string>;
  ledger(entry: LedgerEntry): Promise<void>;
  fetch?: typeof fetch;
  now?: () => Date;
}

export type RefusalCode =
  | "free-path"
  | "not-ai-agent"
  | "call-limit"
  | "budget"
  | "brake"
  | "quote";

export class RouterRefusal extends Error {
  readonly code: RefusalCode;
  constructor(code: RefusalCode, message: string) {
    super(message);
    this.code = code;
  }
}

const MODELS_TTL_MS = 5 * 60 * 1000;

/**
 * The only code that pays for inference. It refuses anything but a settled scan whose package is
 * in AI_PACKAGES, reads the price from the provider's 402 before paying, refuses a quote that would
 * take the scan past its budget, and writes every paid call to the ledger.
 */
export function createModelRouter(cfg: RouterConfig, deps: RouterDeps) {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? (() => new Date());
  const spent = new Map<string, bigint>();
  const calls = new Map<string, number>();
  const day = { key: "", spent: 0n };
  let models: { at: number; ids: Set<string> } | null = null;

  async function liveModels(base: string): Promise<Set<string> | null> {
    if (models && now().getTime() - models.at < MODELS_TTL_MS) return models.ids;
    try {
      const res = await doFetch(`${new URL(base).origin}/v1/models`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { data?: { id?: string }[] };
      const ids = new Set((body.data ?? []).map((m) => m.id).filter((id): id is string => !!id));
      models = { at: now().getTime(), ids };
      return ids;
    } catch {
      return null;
    }
  }

  async function pickModel(base: string, agent: AiAgent): Promise<string> {
    const { candidates } = cfg.agents[agent];
    const ids = await liveModels(base);
    return candidates.find((m) => ids?.has(m)) ?? (candidates[0] as string);
  }

  async function gate(req: CompletionRequest): Promise<bigint> {
    if (!(AI_AGENTS as readonly string[]).includes(req.agent)) {
      throw new RouterRefusal("not-ai-agent", `${req.agent} may not call a model`);
    }
    const scan = await deps.getScan(req.scanId);
    const aiPackage = (AI_PACKAGES as readonly string[]).includes(scan?.package ?? "");
    if (!scan?.payment || !aiPackage) {
      throw new RouterRefusal("free-path", `scan ${req.scanId} is not a settled AI scan`);
    }
    const key = `${req.scanId}:${req.agent}`;
    const used = calls.get(key) ?? 0;
    if (used >= cfg.agents[req.agent].maxCalls) {
      throw new RouterRefusal("call-limit", `${req.agent} reached its call limit for this scan`);
    }
    calls.set(key, used + 1);
    return (BigInt(scan.payment.amount) * BigInt(cfg.budgetBps)) / 10000n;
  }

  /** Counts a quote against the scan and the day before paying, so parallel calls cannot overspend. */
  function reserve(scanId: string, amount: bigint) {
    spent.set(scanId, (spent.get(scanId) ?? 0n) + amount);
    day.spent += amount;
  }

  function checkSpend(scanId: string, quoted: bigint, budget: bigint) {
    const today = now().toISOString().slice(0, 10);
    if (day.key !== today) Object.assign(day, { key: today, spent: 0n });
    if (quoted > cfg.maxPerCall || day.spent + quoted > cfg.maxPerDay) {
      throw new RouterRefusal("brake", `quote ${quoted} hits the emergency brake`);
    }
    if ((spent.get(scanId) ?? 0n) + quoted > budget) {
      throw new RouterRefusal("budget", `quote ${quoted} exceeds the remaining scan budget`);
    }
  }

  async function devCompletion(req: CompletionRequest, maxTokens: number): Promise<Completion> {
    const dev = cfg.dev as NonNullable<RouterConfig["dev"]>;
    const res = await doFetch(`${dev.url.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${dev.apiKey}` },
      body: JSON.stringify({ model: dev.model, messages: req.messages, max_tokens: maxTokens }),
    });
    if (!res.ok) throw new Error(`dev provider ${res.status}`);
    const content = readContent(await res.json());
    await deps.ledger({
      v: 1,
      type: "cost",
      lane: cfg.lane,
      network: INFERENCE_NETWORK,
      purpose: "inference (dev, not counted)",
      scanId: req.scanId,
      agent: req.agent,
      model: dev.model,
      ts: now().toISOString(),
    });
    return { content, model: dev.model, quoted: "0", dev: true };
  }

  async function complete(req: CompletionRequest): Promise<Completion> {
    const budget = await gate(req);
    const maxTokens = Math.min(
      req.maxTokens ?? cfg.agents[req.agent].maxTokens,
      cfg.agents[req.agent].maxTokens,
    );
    if (cfg.dev) return devCompletion(req, maxTokens);

    let lastError: unknown;
    for (const base of cfg.baseUrls) {
      const url = `${base.replace(/\/$/, "")}/chat/completions`;
      const model = await pickModel(base, req.agent);
      const body = JSON.stringify({ model, messages: req.messages, max_tokens: maxTokens });
      const headers = { "content-type": "application/json" };
      let unpaid: Response;
      try {
        unpaid = await doFetch(url, {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(15000),
        });
      } catch (err) {
        lastError = err;
        continue;
      }
      if (unpaid.status !== 402) {
        lastError = new Error(`${base} answered ${unpaid.status} without payment`);
        continue;
      }
      const required = decodePaymentRequiredHeader(unpaid.headers.get("payment-required") ?? "");
      const accept = required.accepts.find((a) => a.network === INFERENCE_NETWORK);
      if (!accept)
        throw new RouterRefusal("quote", `${base} offers no ${INFERENCE_NETWORK} option`);
      const quoted = BigInt(accept.amount);
      checkSpend(req.scanId, quoted, budget);
      reserve(req.scanId, quoted);
      let signature: string;
      try {
        signature = await deps.pay({ ...required, accepts: [accept] });
      } catch (err) {
        reserve(req.scanId, -quoted);
        throw err;
      }
      const paid = await doFetch(url, {
        method: "POST",
        headers: { ...headers, "payment-signature": signature },
        body,
        signal: AbortSignal.timeout(120000),
      });
      const settlement = paid.headers.get("payment-response");
      const txId = settlement ? decodePaymentResponseHeader(settlement).transaction : undefined;
      if (settlement) {
        await deps.ledger({
          v: 1,
          type: "cost",
          lane: cfg.lane,
          network: INFERENCE_NETWORK,
          ...(txId ? { txId, explorerUrl: `https://basescan.org/tx/${txId}` } : {}),
          asset: accept.asset,
          amount: accept.amount,
          quotedAmount: accept.amount,
          purpose: paid.ok ? "inference" : `inference (provider answered ${paid.status})`,
          scanId: req.scanId,
          agent: req.agent,
          model,
          ts: now().toISOString(),
        });
      }
      if (!paid.ok) throw new Error(`${base} answered ${paid.status} after payment`);
      const content = readContent(await paid.json());
      return { content, model, quoted: accept.amount, ...(txId ? { txId } : {}), dev: false };
    }
    throw new Error(`no inference provider reachable: ${String(lastError)}`);
  }

  /** Start-up probe: an unpaid request per agent to read a quote. Never pays. */
  async function probe(prompts: Record<AiAgent, string>) {
    const results: {
      base: string;
      agent: AiAgent;
      model: string;
      quote?: string;
      error?: string;
    }[] = [];
    for (const base of cfg.baseUrls) {
      for (const agent of AI_AGENTS) {
        const model = await pickModel(base, agent);
        try {
          const res = await doFetch(`${base.replace(/\/$/, "")}/chat/completions`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              model,
              messages: [{ role: "user", content: prompts[agent] }],
              max_tokens: cfg.agents[agent].maxTokens,
            }),
            signal: AbortSignal.timeout(15000),
          });
          if (res.status !== 402) {
            results.push({ base, agent, model, error: `status ${res.status}` });
            continue;
          }
          const required = decodePaymentRequiredHeader(res.headers.get("payment-required") ?? "");
          const accept = required.accepts.find((a) => a.network === INFERENCE_NETWORK);
          results.push({
            base,
            agent,
            model,
            ...(accept ? { quote: accept.amount } : { error: "no base option" }),
          });
        } catch (err) {
          results.push({ base, agent, model, error: String(err) });
        }
      }
    }
    return results;
  }

  return { complete, probe, spentOn: (scanId: string) => (spent.get(scanId) ?? 0n).toString() };
}

export type ModelRouter = ReturnType<typeof createModelRouter>;

function readContent(body: unknown): string {
  const content = (body as { choices?: { message?: { content?: unknown } }[] }).choices?.[0]
    ?.message?.content;
  if (typeof content !== "string") throw new Error("provider answered without message content");
  return content;
}
