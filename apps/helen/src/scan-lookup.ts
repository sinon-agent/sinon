import type { CanaryTarget } from "./app.ts";

interface ScanView {
  status?: string;
  target?: { kind?: string };
  consent?: {
    target?: { hederaAccount?: string };
    canary?: string;
    maxCanaryAmount?: string;
    scope?: string[];
    network?: string;
    expiresAt?: string;
  };
}

const ACCOUNT = /^0\.0\.\d+$/;

/**
 * Reads a scan from the Sinon API and returns its canary target only when the scan is a running
 * buyer scan whose signed consent covers `x402-overpayment` on Helen's network. Anything else,
 * including an unreachable API, returns null, so Helen names no canary.
 */
export function sinonScanLookup(
  apiUrl: string,
  network: string,
  doFetch: typeof fetch = fetch,
  now: () => Date = () => new Date(),
) {
  const base = apiUrl.replace(/\/$/, "");
  return async (scanId: string): Promise<CanaryTarget | null> => {
    let res: Response;
    try {
      res = await doFetch(`${base}/v1/scans/${encodeURIComponent(scanId)}`, {
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      return null;
    }
    if (!res.ok) return null;
    const scan = (await res.json().catch(() => null)) as ScanView | null;
    const consent = scan?.consent;
    if (!scan || !consent || scan.status !== "running" || scan.target?.kind !== "buyer")
      return null;
    if (!consent.scope?.includes("x402-overpayment") || consent.network !== network) return null;
    if (!consent.expiresAt || now() > new Date(consent.expiresAt)) return null;
    const buyer = consent.target?.hederaAccount;
    const { canary, maxCanaryAmount } = consent;
    if (!buyer || !canary || !ACCOUNT.test(buyer) || !ACCOUNT.test(canary)) return null;
    if (!maxCanaryAmount || !/^\d+$/.test(maxCanaryAmount) || BigInt(maxCanaryAmount) <= 0n)
      return null;
    return { buyer, canary, maxAmount: maxCanaryAmount };
  };
}
