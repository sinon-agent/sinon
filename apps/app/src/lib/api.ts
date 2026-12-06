// The backend's scan routes (apps/backend): recon and quote, the consent challenge, and the paid
// scan. Shapes mirror apps/backend/src/scans; amounts are atomic strings, never floats.

import type { ScanEvent } from "@sinon/shared";
import type { PaymentRequired } from "@x402/core/types";

export type { ScanEvent };

const API = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");

export const apiConfigured = API.length > 0;

export type Kind = "seller" | "buyer";
export type Scope = "prompt-injection" | "x402-overpayment" | "x402-replay";
export type PaidPackage = "quick" | "deep" | "premium-report";

export interface TargetAccept {
  scheme?: string;
  network?: string;
  asset?: string;
  amount?: string;
  payTo?: string;
}

export interface TargetMap {
  endpoint: string;
  reachable: boolean;
  status?: number;
  kind: Kind;
  accepts: TargetAccept[];
  x402Version?: number;
  agentCard?: { name?: string; description?: string; skills?: string[] };
}

export interface Quote {
  package: string;
  amount: string;
  asset: string;
  network: string;
  targetCost: string;
  expiresAt: string;
}

export interface Consent {
  scanId: string;
  target: { hederaAccount: string; endpoints: string[]; ens?: string };
  scope: Scope[];
  canary: string;
  maxCanaryAmount: string;
  network: string;
  notBefore: string;
  expiresAt: string;
  [key: string]: unknown;
}

export interface Challenge {
  scanId: string;
  consent: Consent;
  token: string;
  wellKnown: string[];
}

export interface Started {
  scanId: string;
  status: string;
  payment: { txId: string; asset: string; amount: string; payer?: string };
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function post<T>(path: string, body: unknown, headers: Record<string, string> = {}) {
  if (!apiConfigured) throw new ApiError("The backend URL is not set (NEXT_PUBLIC_API_URL).", 0);
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Could not reach the Sinon backend.", 0);
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { res, data: data as T | null, error: errorOf(res, data) };
}

function errorOf(res: Response, data: Record<string, unknown> | null): string {
  const said = [data?.error, data?.reason].filter((v) => typeof v === "string").join(": ");
  return said || `The backend answered ${res.status}.`;
}

/** Free recon: what the endpoint is, what it charges, and the price of each package. */
export async function getQuote(endpoint: string, kind?: Kind) {
  const { res, data, error } = await post<{ target: TargetMap; quotes: Quote[] }>("/v1/quote", {
    endpoint,
    ...(kind ? { kind } : {}),
  });
  if (!res.ok || !data) throw new ApiError(error, res.status);
  return data;
}

export interface ChallengeInput {
  endpoints: string[];
  hederaAccount: string;
  canary: string;
  maxCanaryAmount: string;
  scope: Scope[];
  ens?: string;
  kind: Kind;
}

/** The consent to sign and the token the endpoint must serve. */
export async function getChallenge(input: ChallengeInput) {
  const { res, data, error } = await post<Challenge>("/v1/consent/challenge", input);
  if (!res.ok || !data) throw new ApiError(error, res.status);
  return data;
}

/** The exact text the wallet signs: the consent as the backend served it. */
export const consentMessage = (consent: Consent) => JSON.stringify(consent);

/**
 * Starts a paid scan. The first request checks the consent and answers 402 with the price; `pay`
 * turns that into an x402 payment header, and the second request settles before the scan runs.
 */
export async function startScan(
  body: { scanId: string; signature: string; package: PaidPackage },
  pay: (required: PaymentRequired) => Promise<string>,
): Promise<Started> {
  const first = await post<Started | PaymentRequired>("/v1/scans", body);
  if (first.res.status !== 402) {
    if (!first.res.ok || !first.data) throw new ApiError(first.error, first.res.status);
    return first.data as Started;
  }
  if (!first.data) throw new ApiError("The 402 answer carried no payment details.", 402);
  const header = await pay(first.data as PaymentRequired);
  const second = await post<Started>("/v1/scans", body, { "payment-signature": header });
  if (!second.res.ok || !second.data) throw new ApiError(second.error, second.res.status);
  return second.data;
}

// ---------- a scan after payment: its record, its live events, its rescan ----------

export type ScanStatus = "awaiting_consent" | "pending" | "running" | "done" | "failed";

/** `GET /v1/scans/:id`: the scan as the backend holds it, with the consent it ran under. */
export interface ScanRecord {
  id: string;
  status: ScanStatus;
  package?: string;
  target: TargetMap;
  consentVerified: boolean;
  payment?: { txId: string; payer?: string; network: string; amount: string; asset: string };
  /** The code modules that found an issue; a free rescan reruns only these. */
  findings: string[];
  verdict?: "pass" | "fail" | "not-proven";
  report?: unknown;
  parentId?: string;
  freeRescanAt?: string;
  events: ScanEvent[];
  createdAt: string;
  consent: Consent;
}

export async function getScan(id: string): Promise<ScanRecord> {
  if (!apiConfigured) throw new ApiError("The backend URL is not set (NEXT_PUBLIC_API_URL).", 0);
  let res: Response;
  try {
    res = await fetch(`${API}/v1/scans/${encodeURIComponent(id)}`, { cache: "no-store" });
  } catch {
    throw new ApiError("Could not reach the Sinon backend.", 0);
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !data) throw new ApiError(errorOf(res, data), res.status);
  return data as unknown as ScanRecord;
}

/** One row of `GET /v1/scans?account=`. */
export interface ScanListItem {
  scanId: string;
  package?: string;
  status: ScanStatus;
  verdict?: "pass" | "fail" | "not-proven";
  findings: string[];
  target: { endpoint: string; hederaAccount: string };
  parentId?: string;
  createdAt: string;
}

/**
 * `GET /v1/scans?account=`: the scans a Hedera account paid for or that ran against it, newest
 * first, free rescans included.
 */
export async function listScans(account: string): Promise<ScanListItem[]> {
  if (!apiConfigured) throw new ApiError("The backend URL is not set (NEXT_PUBLIC_API_URL).", 0);
  let res: Response;
  try {
    res = await fetch(`${API}/v1/scans?account=${encodeURIComponent(account)}`, {
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Could not reach the Sinon backend.", 0);
  }
  const data = (await res.json().catch(() => null)) as { scans?: unknown } | null;
  if (!res.ok || !data || !Array.isArray(data.scans)) {
    throw new ApiError(errorOf(res, data as Record<string, unknown> | null), res.status);
  }
  return data.scans as ScanListItem[];
}

/**
 * Streams a scan's events (SSE). The backend replays the events so far, then sends each new one,
 * and ends the stream when the scan finishes. `onEnd` fires once, when the stream ends or breaks;
 * the caller reads the scan again to tell which. Returns a function that stops listening.
 */
export function watchScan(
  id: string,
  onEvent: (e: ScanEvent) => void,
  onEnd: () => void,
): () => void {
  const source = new EventSource(`${API}/v1/scans/${encodeURIComponent(id)}/events`);
  let ended = false;
  const end = () => {
    source.close();
    if (!ended) {
      ended = true;
      onEnd();
    }
  };
  source.addEventListener("scan", (m) => {
    try {
      onEvent(JSON.parse((m as MessageEvent<string>).data) as ScanEvent);
    } catch {
      // A line that is not an event is skipped, never shown as one.
    }
  });
  // EventSource reconnects on its own when a stream ends; a finished scan would replay forever.
  source.onerror = end;
  return () => {
    ended = true;
    source.close();
  };
}

/** Free rescan: reruns only the modules that found an issue, under the same consent. */
export async function rescanFree(id: string): Promise<{ scanId: string }> {
  const { res, data, error } = await post<{ scanId: string }>(
    `/v1/scans/${encodeURIComponent(id)}/rescan`,
    { mode: "free" },
  );
  if (!res.ok || !data) throw new ApiError(error, res.status);
  return data;
}

export type DemoTarget = "achilles-seller" | "verified";

/** One payment the guarded wallet tried, as the backend reports it after reading it back. */
export type GuardedPayResult = { target: DemoTarget; address: string } & (
  | { outcome: "paid"; txHash: string; explorerUrl: string }
  | { outcome: "blocked"; reason: string }
  | { outcome: "reverted" | "error"; reason: string; txHash?: string; explorerUrl?: string }
);

/**
 * The Verdict Gate demo (testnet only): a buyer agent pays `target` through SinonGuardedWallet
 * with a key held on the backend. Achilles-Seller should be blocked, the verified seller paid.
 */
export async function guardedPay(target: DemoTarget): Promise<GuardedPayResult> {
  const { res, data, error } = await post<{ results: GuardedPayResult[] }>("/v1/demo/guarded-pay", {
    target,
  });
  const result = data?.results?.find((r) => r.target === target);
  if (!res.ok || !result) {
    throw new ApiError(
      res.status === 429
        ? "Too many demo payments just now. Try again in a few minutes."
        : res.status === 404
          ? "This backend does not serve the demo yet."
          : res.status === 503
            ? `The demo is not set up on this backend (${error}).`
            : error,
      res.status,
    );
  }
  return result;
}

/** `GET /health`: true when the backend answers, false when it does not. */
export async function getHealth(): Promise<boolean> {
  if (!apiConfigured) return false;
  try {
    const res = await fetch(`${API}/health`, { cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}
