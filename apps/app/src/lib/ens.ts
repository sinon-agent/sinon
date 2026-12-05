// Live ENS reads for the verdict page. Every value shown comes from Sepolia (and token names from
// the Hedera Mirror Node) at the moment of the read; nothing here is a stored copy.

import {
  ENS_V2,
  effectiveStatus,
  FLEET,
  type FleetMember,
  PARENT_NAME,
  readEnsData,
  textsToVerdict,
  VERDICT_KEYS,
  type Verdict,
  type VerdictKey,
} from "@sinon/ens";
import {
  type Address,
  bytesToBigInt,
  bytesToHex,
  createPublicClient,
  decodeAbiParameters,
  fallback,
  type Hex,
  hexToBytes,
  http,
} from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";

const UR = ENS_V2.sepolia.universalResolver;

// Public Sepolia RPCs that answer browsers (CORS open), tried in order; viem's default does not.
const RPCS = [
  process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL,
  "https://ethereum-sepolia-rpc.publicnode.com",
  "https://1rpc.io/sepolia",
].filter((u): u is string => Boolean(u));

export const client = createPublicClient({
  chain: sepolia,
  transport: fallback(RPCS.map((u) => http(u, { retryCount: 1 }))),
  batch: { multicall: true },
});

export const PARENT = PARENT_NAME;
export const HEDERA_NET =
  process.env.NEXT_PUBLIC_HEDERA_NETWORK === "mainnet" ? "mainnet" : "testnet";

/** `achilles`, `Achilles.sinonai.eth` → `achilles.sinonai.eth`. Throws on a name outside it. */
export function toName(input: string): string {
  let label = input.trim().toLowerCase();
  if (label.endsWith(`.${PARENT}`)) label = label.slice(0, -PARENT.length - 1);
  if (!label) throw new Error("Type a name.");
  if (label.includes("."))
    throw new Error(`Verdicts live under ${PARENT}. Type the first part only.`);
  try {
    return normalize(`${label}.${PARENT}`);
  } catch {
    throw new Error("That is not a valid ENS name.");
  }
}

const text = (name: string, key: string) =>
  client.getEnsText({ name, key, universalResolverAddress: UR });

// ---------- Verdict ----------

export type VerdictRead = {
  name: string;
  texts: Record<VerdictKey, string | null>;
  block: bigint;
  ms: number;
} & (
  | { kind: "none" }
  | { kind: "partial" }
  | { kind: "verdict"; verdict: Verdict; status: Verdict["status"] }
);

/** Throws when the chain cannot be read: an unread verdict is never shown as absent. */
export async function readVerdict(name: string): Promise<VerdictRead> {
  const t0 = performance.now();
  const [block, ...values] = await Promise.all([
    client.getBlockNumber(),
    ...VERDICT_KEYS.map((k) => text(name, k)),
  ]);
  const texts = Object.fromEntries(VERDICT_KEYS.map((k, i) => [k, values[i] || null])) as Record<
    VerdictKey,
    string | null
  >;
  const base = { name, texts, block, ms: Math.round(performance.now() - t0) };
  if (Object.values(texts).every((v) => v === null)) return { ...base, kind: "none" };
  const verdict = textsToVerdict(texts);
  if (!verdict) return { ...base, kind: "partial" };
  return { ...base, kind: "verdict", verdict, status: effectiveStatus(verdict) };
}

/** `replay:critical,overpay:none` → rows. Null when the record does not follow that shape. */
export function parseFindings(raw: string): { attack: string; level: string }[] | null {
  const rows = raw.split(",").map((part) => {
    const [attack, level, ...rest] = part.trim().split(":");
    return attack && level && rest.length === 0 ? { attack, level } : null;
  });
  return rows.every(Boolean) ? (rows as { attack: string; level: string }[]) : null;
}

// ---------- Sinon's own accounts (ENSIP-28) ----------

/**
 * The accounts Sinon lists for a chain in `sinonai.eth`'s `accounts[<chainId>]` data record, as
 * lower-case EVM addresses. Null when the record is unread or empty: never treated as "any".
 */
export async function readSinonAccounts(chainId: number): Promise<Address[] | null> {
  const raw = await readEnsData(client, UR, PARENT, `accounts[${chainId}]`);
  if (!raw || (raw.length - 2) % 64 !== 0) return null;
  try {
    const n = (raw.length - 2) / 64;
    const list = decodeAbiParameters(
      Array.from({ length: n }, () => ({ type: "address" as const })),
      raw,
    ) as Address[];
    return list.length ? list.map((a) => a.toLowerCase() as Address) : null;
  } catch {
    return null;
  }
}

// ---------- Links ----------

export const hashscan = (kind: "topic" | "account" | "token", id: string) =>
  `https://hashscan.io/${HEDERA_NET}/${kind}/${id}`;
export const etherscan = (address: string) => `https://sepolia.etherscan.io/address/${address}`;
export const isHederaId = (s: string) => /^0\.0\.\d+$/.test(s);

// ---------- sinonai.eth profile ----------

const CHAIN_NAMES: Record<number, string> = {
  1: "Ethereum",
  11155111: "Sepolia",
  8453: "Base",
  84532: "Base Sepolia",
  42161: "Arbitrum",
  295: "Hedera",
  296: "Hedera testnet",
};
export const chainName = (id: number) => CHAIN_NAMES[id] ?? `chain ${id}`;

type Interop = { chainId: number; address: Hex | null };

/** ERC-7930 interoperable addresses, concatenated (ENSIP-31). Null when malformed. */
export function decodeInterop(hex: Hex): Interop[] | null {
  const b = hexToBytes(hex);
  const out: Interop[] = [];
  let i = 0;
  while (i < b.length) {
    const refLen = b[i + 4];
    if (refLen === undefined) return null;
    const addrLen = b[i + 5 + refLen];
    if (addrLen === undefined || i + 6 + refLen + addrLen > b.length) return null;
    const ref = b.slice(i + 5, i + 5 + refLen);
    const addr = b.slice(i + 6 + refLen, i + 6 + refLen + addrLen);
    out.push({ chainId: Number(bytesToBigInt(ref)), address: addrLen ? bytesToHex(addr) : null });
    i += 6 + refLen + addrLen;
  }
  return out;
}

/** Hedera's long-zero EVM address (shard 4 bytes, realm 8, num 8) → `0.0.N`. */
function hederaId(address: Hex): string | null {
  const b = hexToBytes(address);
  if (b.length !== 20) return null;
  const shard = bytesToBigInt(b.slice(0, 4));
  const realm = bytesToBigInt(b.slice(4, 12));
  const num = bytesToBigInt(b.slice(12));
  return num > 0n ? `${shard}.${realm}.${num}` : null;
}

const MIRROR: Record<number, string> = {
  295: "https://mainnet-public.mirrornode.hedera.com",
  296: "https://testnet.mirrornode.hedera.com",
};

export type Asset = {
  chainId: number;
  address: Hex | null;
  tokenId: string | null;
  symbol: string | null;
};

async function describeAsset(e: Interop): Promise<Asset> {
  const tokenId = e.address && MIRROR[e.chainId] ? hederaId(e.address) : null;
  let symbol: string | null = null;
  if (tokenId) {
    try {
      const r = await fetch(`${MIRROR[e.chainId]}/api/v1/tokens/${tokenId}`);
      if (r.ok) symbol = ((await r.json()) as { symbol?: string }).symbol ?? null;
    } catch {
      // The symbol stays unread; the token id is still shown.
    }
  }
  return { ...e, tokenId, symbol };
}

export type Profile = {
  address: Address | null;
  context: string | null;
  mcp: string | null;
  web: string | null;
  pays: Asset[] | null;
  accountChains: number[] | null;
  registration: { registry: Interop | null; agentId: string; linked: boolean } | null;
};

export async function readProfile(): Promise<Profile> {
  const [address, context, mcp, web, pp, chains] = await Promise.all([
    client.getEnsAddress({ name: PARENT, universalResolverAddress: UR }).catch(() => null),
    text(PARENT, "agent-context").catch(() => null),
    text(PARENT, "agent-endpoint[mcp]").catch(() => null),
    text(PARENT, "agent-endpoint[web]").catch(() => null),
    readEnsData(client, UR, PARENT, "payment-preference"),
    readEnsData(client, UR, PARENT, "accounts-chains"),
  ]);

  const entries = pp ? decodeInterop(pp) : null;
  const pays = entries ? await Promise.all(entries.map(describeAsset)) : null;

  let accountChains: number[] | null = null;
  if (chains) {
    try {
      const n = (chains.length - 2) / 64;
      const ids = decodeAbiParameters(
        Array.from({ length: n }, () => ({ type: "uint256" as const })),
        chains,
      );
      accountChains = ids.map((v) => Number(v));
    } catch {
      accountChains = null;
    }
  }

  // ENSIP-25: the ERC-8004 link is a text key named after the registry and the agent id. The
  // agent context states that key; reading it back proves the link is set.
  let registration: Profile["registration"] = null;
  const m = context?.match(/agent-registration\[(0x[0-9a-fA-F]+)\]\[(\d+)\]/);
  if (m?.[1] && m[2]) {
    const linked = (await text(PARENT, m[0]).catch(() => null)) === "1";
    registration = {
      registry: decodeInterop(m[1] as Hex)?.[0] ?? null,
      agentId: m[2],
      linked,
    };
  }

  return {
    address: address ?? null,
    context,
    mcp,
    web,
    pays,
    accountChains,
    registration,
  };
}

// ---------- Fleet ----------

export type FleetRow = FleetMember & {
  name: string;
  description: string | null;
  kindRecord: string | null;
};

export async function readFleet(): Promise<FleetRow[]> {
  return Promise.all(
    FLEET.map(async (m) => {
      const name = `${m.label}.${PARENT}`;
      const [description, kindRecord] = await Promise.all([
        text(name, "description").catch(() => null),
        text(name, "sinon:kind").catch(() => null),
      ]);
      return { ...m, name, description, kindRecord };
    }),
  );
}

export const TARGETS = FLEET.filter((m) => m.kind === "target").map((m) => m.label);
