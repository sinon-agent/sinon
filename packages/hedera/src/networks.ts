export type HederaNetwork = "hedera:testnet" | "hedera:mainnet";

const short = (network: HederaNetwork) => (network === "hedera:mainnet" ? "mainnet" : "testnet");

export function mirrorNodeUrl(network: HederaNetwork): string {
  return `https://${short(network)}.mirrornode.hedera.com`;
}

export function hashscanTx(network: HederaNetwork, txId: string): string {
  return `https://hashscan.io/${short(network)}/transaction/${txId}`;
}

export function hashscanTopic(network: HederaNetwork, topicId: string): string {
  return `https://hashscan.io/${short(network)}/topic/${topicId}`;
}

export function isHederaNetwork(value: string): value is HederaNetwork {
  return value === "hedera:testnet" || value === "hedera:mainnet";
}

export interface MirrorRetryOptions {
  /** Attempts in total, the first included. */
  tries?: number;
  /** Wait before the second attempt; doubles after each retry. */
  baseDelayMs?: number;
  fetch?: typeof fetch;
}

/**
 * A fetch for Mirror Node reads that retries what a busy public node answers while it is up:
 * a network error, 429 and 5xx (the testnet node answers "Service Unavailable" in bursts). Any
 * other status, a 404 included, returns at once. After the last try it returns the last response
 * or rethrows the last error, so callers keep reading an unreadable node as unknown.
 */
export function mirrorFetch(opts: MirrorRetryOptions = {}): typeof fetch {
  const tries = Math.max(1, opts.tries ?? 4);
  const base = opts.baseDelayMs ?? 500;
  const doFetch = opts.fetch ?? fetch;
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    let last: Response | undefined;
    let error: unknown;
    for (let i = 0; i < tries; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, base * 2 ** (i - 1)));
      try {
        last = await doFetch(input, init);
        error = undefined;
        if (last.status !== 429 && last.status < 500) return last;
      } catch (err) {
        error = err;
      }
    }
    if (last && error === undefined) return last;
    throw error;
  }) as typeof fetch;
}
