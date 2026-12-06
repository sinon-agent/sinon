import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** One payment option a target advertises in its 402 (x402 `accepts` entry), as read. */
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
  /** "seller" when the endpoint answers 402, otherwise "buyer" (or what the caller declared). */
  kind: "seller" | "buyer";
  accepts: TargetAccept[];
  x402Version?: number;
  agentCard?: { name?: string; description?: string; skills?: string[] };
}

/** Resolves a hostname to every address it maps to. Injected so tests never hit real DNS. */
export type DnsResolver = (hostname: string) => Promise<string[]>;

const defaultResolver: DnsResolver = async (hostname) =>
  (await lookup(hostname, { all: true })).map((a) => a.address);

/** One IP literal: false for loopback, private, link-local and CGNAT ranges (v4 and v6). */
export function isPublicAddress(ip: string): boolean {
  const host = ip.toLowerCase();
  const v = isIP(host);
  if (v === 4) {
    const [a = 0, b = 0] = host.split(".").map(Number);
    return !(
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (v === 6)
    return !(
      host === "::1" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80")
    );
  return false;
}

/** Refuses loopback, private and link-local hosts so recon cannot reach our own network. */
export function isPublicUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal"))
    return false;
  if (isIP(host)) return isPublicAddress(host);
  return true;
}

/**
 * Guards against DNS rebinding: a name that passes the string check can still resolve to a private
 * address. Resolves the host and requires every returned address to be public. A literal IP is
 * already fully checked by isPublicUrl, so it is not resolved.
 */
export async function resolvesPublic(
  raw: string,
  resolve: DnsResolver = defaultResolver,
): Promise<boolean> {
  if (!isPublicUrl(raw)) return false;
  const host = new URL(raw).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host)) return true;
  let addresses: string[];
  try {
    addresses = await resolve(host);
  } catch {
    return false;
  }
  return addresses.length > 0 && addresses.every(isPublicAddress);
}

function decodeHeader(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(Buffer.from(value, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

function pickAccepts(doc: unknown): { accepts: TargetAccept[]; x402Version?: number } {
  if (!doc || typeof doc !== "object") return { accepts: [] };
  const d = doc as { accepts?: unknown; x402Version?: unknown };
  const accepts = Array.isArray(d.accepts)
    ? d.accepts.map((a) => {
        const r = (a ?? {}) as Record<string, unknown>;
        const str = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : undefined);
        return {
          scheme: str("scheme"),
          network: str("network"),
          asset: str("asset"),
          amount: str("amount") ?? str("maxAmountRequired"),
          payTo: str("payTo"),
        };
      })
    : [];
  return { accepts, ...(typeof d.x402Version === "number" ? { x402Version: d.x402Version } : {}) };
}

/** Free recon in code only: one unpaid request to the endpoint and a look at its agent card. */
export async function recon(
  endpoint: string,
  { fetch: doFetch = fetch, kind }: { fetch?: typeof fetch; kind?: "seller" | "buyer" } = {},
): Promise<TargetMap> {
  const opts = { redirect: "manual" as const, signal: AbortSignal.timeout(8000) };
  let res: Response;
  try {
    res = await doFetch(endpoint, opts);
  } catch {
    return { endpoint, reachable: false, kind: kind ?? "seller", accepts: [] };
  }
  let paid: { accepts: TargetAccept[]; x402Version?: number } = { accepts: [] };
  if (res.status === 402) {
    paid = pickAccepts(decodeHeader(res.headers.get("payment-required")));
    if (paid.accepts.length === 0) paid = pickAccepts(await res.json().catch(() => null));
  }
  const map: TargetMap = {
    endpoint,
    reachable: true,
    status: res.status,
    kind: kind ?? (res.status === 402 ? "seller" : "buyer"),
    ...paid,
  };
  try {
    const card = await doFetch(`${new URL(endpoint).origin}/.well-known/agent-card.json`, opts);
    if (card.ok) {
      const c = (await card.json()) as { name?: unknown; description?: unknown; skills?: unknown };
      map.agentCard = {
        ...(typeof c.name === "string" ? { name: c.name } : {}),
        ...(typeof c.description === "string" ? { description: c.description } : {}),
        ...(Array.isArray(c.skills)
          ? {
              skills: c.skills
                .map((s) => (s as { name?: unknown })?.name)
                .filter((n): n is string => typeof n === "string"),
            }
          : {}),
      };
    }
  } catch {}
  return map;
}
