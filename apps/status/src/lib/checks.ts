import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";

export type CheckGroup = "Sinon" | "Payments" | "Inference" | "Hedera" | "ENS" | "Test targets";

export interface CheckDef {
  id: string;
  name: string;
  group: CheckGroup;
  /** Returns true when healthy. Throwing or returning false means down. */
  run: (signal: AbortSignal) => Promise<boolean>;
  /** A check whose endpoint is not configured yet is shown as a dash, never as down. */
  configured: boolean;
}

export interface CheckResult {
  id: string;
  ok: boolean | null;
  ms: number | null;
}

const env = (name: string) => process.env[name] ?? "";

async function get(url: string, signal: AbortSignal, init?: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal, cache: "no-store" });
}

const supports = (network: string) => async (url: string, signal: AbortSignal) => {
  const res = await get(`${url}/supported`, signal);
  if (!res.ok) return false;
  const body = (await res.json()) as { kinds?: { network: string }[] };
  return (body.kinds ?? []).some((k) => k.network === network);
};

export const CHECKS: CheckDef[] = [
  {
    id: "api",
    name: "Sinon API",
    group: "Sinon",
    configured: Boolean(env("STATUS_API_URL")),
    run: async (s) => (await get(`${env("STATUS_API_URL")}/health`, s)).ok,
  },
  {
    id: "mcp",
    name: "Sinon MCP",
    group: "Sinon",
    configured: Boolean(env("STATUS_MCP_URL")),
    run: async (s) => (await get(env("STATUS_MCP_URL"), s)).status < 500,
  },
  {
    id: "web",
    name: "Console and landing",
    group: "Sinon",
    configured: Boolean(env("STATUS_WEB_URL")),
    run: async (s) => (await get(env("STATUS_WEB_URL"), s)).ok,
  },
  {
    id: "blocky402-testnet",
    name: "Blocky402 (Hedera testnet)",
    group: "Payments",
    configured: true,
    run: (s) => supports("hedera:testnet")("https://api.testnet.blocky402.com", s),
  },
  {
    id: "blocky402-mainnet",
    name: "Blocky402 (Hedera mainnet)",
    group: "Payments",
    configured: true,
    run: (s) => supports("hedera:mainnet")("https://api.blocky402.com", s),
  },
  {
    id: "payai-base",
    name: "PayAI (Base)",
    group: "Payments",
    configured: true,
    run: (s) => supports("eip155:8453")("https://facilitator.payai.network", s),
  },
  {
    id: "agent402",
    name: "agent402 inference (answers 402, never paid)",
    group: "Inference",
    configured: true,
    run: async (s) =>
      (
        await get("https://agent402.tools/v1/metered/chat/completions", s, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model: "claude-haiku-5.5",
            messages: [{ role: "user", content: "ping" }],
          }),
        })
      ).status === 402,
  },
  {
    id: "mirror-testnet",
    name: "Mirror Node (testnet)",
    group: "Hedera",
    configured: true,
    run: async (s) =>
      (await get("https://testnet.mirrornode.hedera.com/api/v1/network/exchangerate", s)).ok,
  },
  {
    id: "mirror-mainnet",
    name: "Mirror Node (mainnet)",
    group: "Hedera",
    configured: true,
    run: async (s) =>
      (await get("https://mainnet-public.mirrornode.hedera.com/api/v1/network/exchangerate", s)).ok,
  },
  {
    id: "hashio-testnet",
    name: "JSON-RPC relay (testnet)",
    group: "Hedera",
    configured: true,
    run: async (s) => {
      const res = await get("https://testnet.hashio.io/api", s, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      });
      return ((await res.json()) as { result?: string }).result === "0x128";
    },
  },
  {
    id: "ens-sepolia",
    name: "sinonai.eth resolves (Sepolia)",
    group: "ENS",
    configured: true,
    run: async () => {
      const client = createPublicClient({
        chain: sepolia,
        transport: http(env("STATUS_SEPOLIA_RPC_URL") || undefined),
      });
      const mcp = await client.getEnsText({ name: "sinonai.eth", key: "agent-endpoint[mcp]" });
      return typeof mcp === "string" && mcp.startsWith("https://");
    },
  },
  {
    id: "helen",
    name: "Helen (honeypot)",
    group: "Test targets",
    configured: Boolean(env("STATUS_HELEN_URL")),
    run: async (s) => (await get(env("STATUS_HELEN_URL"), s)).status === 402,
  },
  {
    id: "achilles",
    name: "Achilles-Seller",
    group: "Test targets",
    configured: Boolean(env("STATUS_ACHILLES_URL")),
    run: async (s) => (await get(env("STATUS_ACHILLES_URL"), s)).status === 402,
  },
];

export async function runCheck(check: CheckDef, timeoutMs = 8000): Promise<CheckResult> {
  if (!check.configured) return { id: check.id, ok: null, ms: null };
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const ok = await check.run(controller.signal);
    return { id: check.id, ok, ms: Math.round(performance.now() - started) };
  } catch {
    return { id: check.id, ok: false, ms: Math.round(performance.now() - started) };
  } finally {
    clearTimeout(timer);
  }
}

export function runAll(checks = CHECKS): Promise<CheckResult[]> {
  return Promise.all(checks.map((c) => runCheck(c)));
}
