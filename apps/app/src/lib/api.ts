// The backend's scan routes (apps/backend): recon and quote, the consent challenge, and the paid
// scan. Shapes mirror apps/backend/src/scans; amounts are atomic strings, never floats.

import type { PaymentRequired } from "@x402/core/types";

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
