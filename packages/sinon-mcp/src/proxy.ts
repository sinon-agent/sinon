/**
 * The forwarding core of the local proxy. A plain MCP client speaks newline-delimited JSON-RPC over
 * stdio to this process; the proxy relays each message to the Sinon remote MCP endpoint over HTTP
 * and relays the answer back. One rule lives here that the remote cannot enforce for the client: a
 * per-agent spend cap, so an agent that pays for sinon_scan can never be charged more than its owner
 * allowed.
 *
 * Payment signing (turning a 402 payment challenge into a settled x402 payment with the agent key)
 * is not wired yet: this proxy forwards the challenge to the client and refuses it when the amount
 * is over MAX_SPEND. Completing the auto-payment leg will reuse the x402 buyer in `@sinon/x402`.
 */

/** JSON-RPC payment-required code (SEP-1036); the Sinon paid tool answers with it. */
export const PAYMENT_REQUIRED_CODE = -32042;

export interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface ProxyConfig {
  /** The remote MCP endpoint, e.g. https://mcp.sinonai.xyz/mcp. */
  remoteUrl: string;
  /** Injected for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** The most the agent may spend on one paid call, in atomic units of the quoted asset. */
  maxSpend?: bigint;
  /** Extra headers (agent account, authorization) sent to the remote. */
  headers?: Record<string, string>;
}

/** Pulls a spendable amount out of a payment-required error, or null when none can be read. */
export function requiredAmount(error: JsonRpcMessage["error"]): bigint | null {
  const data = error?.data;
  if (!data || typeof data !== "object") return null;
  const body = (data as { body?: unknown }).body;
  const candidates = [data as Record<string, unknown>, (body ?? {}) as Record<string, unknown>];
  for (const c of candidates) {
    const accepts = c.accepts;
    if (Array.isArray(accepts) && accepts.length > 0) {
      const amount = (accepts[0] as { amount?: unknown }).amount;
      if (typeof amount === "string" && /^\d+$/.test(amount)) return BigInt(amount);
    }
    if (typeof c.amount === "string" && /^\d+$/.test(c.amount)) return BigInt(c.amount);
  }
  return null;
}

export function createProxy(config: ProxyConfig) {
  const doFetch = config.fetchImpl ?? fetch;

  async function forwardRemote(message: JsonRpcMessage): Promise<JsonRpcMessage | null> {
    const res = await doFetch(config.remoteUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(config.headers ?? {}),
      },
      body: JSON.stringify(message),
    });
    if (res.status === 202) return null;
    return (await res.json()) as JsonRpcMessage;
  }

  async function handle(message: JsonRpcMessage): Promise<JsonRpcMessage | null> {
    const isNotification = message.id === undefined || message.id === null;
    const response = await forwardRemote(message);
    if (response === null) return null;

    // Guard the spend cap on a paid tool challenge before the client ever sees it.
    if (response.error?.code === PAYMENT_REQUIRED_CODE && config.maxSpend !== undefined) {
      const amount = requiredAmount(response.error);
      if (amount !== null && amount > config.maxSpend) {
        return {
          jsonrpc: "2.0",
          id: message.id ?? null,
          error: {
            code: PAYMENT_REQUIRED_CODE,
            message: `payment of ${amount} is over the MAX_SPEND cap of ${config.maxSpend}; not paying`,
            data: response.error.data,
          },
        };
      }
    }

    return isNotification ? null : response;
  }

  return { handle, forwardRemote };
}
