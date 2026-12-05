// The Treasury's books: Sinon's HCS ledger topic, read straight from the public Mirror Node, so every
// figure can be checked message by message without trusting Sinon's backend. Totals follow the
// backend's /v1/ledger/summary rules (a revenue line from a team account, `counterparty.team`, is
// listed but never counted) and the team's accounts, read live from the `team-accounts` message on
// the registry topic (only Sinon's key can write there): money they pay is ours, so it is listed but
// never counted either. When that list cannot be read, no revenue is counted: under-count, never
// over-count.

import { LedgerEntry } from "@sinon/shared";

export type Lane = "testnet" | "mainnet";

export interface LaneBooks {
  mirror: string;
  /** The `sinon-ledger` topic, or null where the lane is not live yet. */
  topicId: string | null;
  /** Hedera accounts that hold Sinon's money on this lane (docs/accounts.md). */
  wallets: { role: string; account: string | null; note?: string }[];
  usdc: string;
  /** The registry topic carrying the live `team-accounts` list, or null where there is none. */
  registry: string | null;
  network: string;
}

export const BOOKS: Record<Lane, LaneBooks> = {
  testnet: {
    mirror: "https://testnet.mirrornode.hedera.com",
    topicId: "0.0.11740219",
    wallets: [
      { role: "Revenue Wallet", account: "0.0.11740197" },
      { role: "Profit Vault", account: "0.0.11749631" },
    ],
    usdc: "0.0.429274",
    registry: "0.0.11745891",
    network: "hedera:testnet",
  },
  mainnet: {
    mirror: "https://mainnet-public.mirrornode.hedera.com",
    topicId: null,
    wallets: [
      { role: "Revenue Wallet", account: null, note: "Created after the testnet flow is proven." },
      { role: "Profit Vault", account: null, note: "Created after the testnet flow is proven." },
    ],
    usdc: "0.0.456858",
    registry: null,
    network: "hedera:mainnet",
  },
};

export interface LedgerLine {
  seq: number;
  /** Consensus timestamp, `seconds.nanos`. */
  at: string;
  entry: LedgerEntry;
  /** Why a revenue line is not counted (a team payer, or the team list unread). Null when counted. */
  excluded: string | null;
}

export interface Ledger {
  lines: LedgerLine[];
  /** The live team list and the registry message it came from, or null when it could not be read. */
  team: { accounts: string[]; seq: number; topicId: string } | null;
  /** Messages on the topic that are not ledger entries; shown as a count, never guessed at. */
  skipped: number;
}

interface MirrorMessages {
  messages: { sequence_number: number; consensus_timestamp: string; message: string }[];
  links: { next: string | null };
}

const decode = (b64: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));

/** The latest `team-accounts` list for this lane on the registry topic, or null when unread. */
export async function readTeam(lane: Lane): Promise<Ledger["team"]> {
  const books = BOOKS[lane];
  if (!books.registry) return null;
  try {
    const res = await fetch(
      `${books.mirror}/api/v1/topics/${books.registry}/messages?order=desc&limit=25`,
      { cache: "no-store" },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as MirrorMessages;
    for (const m of data.messages) {
      try {
        const j = JSON.parse(decode(m.message)) as Record<string, unknown>;
        if (
          j.type === "team-accounts" &&
          j.network === books.network &&
          Array.isArray(j.accounts) &&
          j.accounts.every((a) => typeof a === "string" && /^0\.0\.\d+$/.test(a))
        )
          return {
            accounts: j.accounts as string[],
            seq: m.sequence_number,
            topicId: books.registry,
          };
      } catch {
        // not JSON
      }
    }
  } catch {
    // unreachable: unread
  }
  return null;
}

/** Every message on the lane's ledger topic, oldest first. */
export async function readLedger(lane: Lane): Promise<Ledger> {
  const books = BOOKS[lane];
  if (!books.topicId) throw new Error(`The ${lane} ledger topic is not live yet.`);
  const team = await readTeam(lane);
  const members = new Set(team?.accounts ?? []);
  const lines: LedgerLine[] = [];
  let skipped = 0;
  let next: string | null = `/api/v1/topics/${books.topicId}/messages?limit=100&order=asc`;
  for (let page = 0; next && page < 100; page++) {
    const res = await fetch(`${books.mirror}${next}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`The Mirror Node answered ${res.status}.`);
    const data = (await res.json()) as MirrorMessages;
    for (const m of data.messages) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(decode(m.message));
      } catch {
        skipped++;
        continue;
      }
      const ok = LedgerEntry.safeParse(parsed);
      if (!ok.success) {
        skipped++;
        continue;
      }
      const payer = ok.data.counterparty?.account ?? "";
      lines.push({
        seq: m.sequence_number,
        at: m.consensus_timestamp,
        entry: ok.data,
        excluded:
          ok.data.type !== "revenue"
            ? null
            : ok.data.counterparty?.team === "unverified" && !members.has(payer)
              ? "team list unread when written, not counted"
              : ok.data.counterparty?.team || members.has(payer)
                ? "team account, not counted"
                : !team
                  ? "team list unread, not counted"
                  : null,
      });
    }
    next = data.links.next;
  }
  return { lines, team, skipped };
}

export interface AssetBooks {
  asset: string;
  revenue: bigint;
  cost: bigint;
  refund: bigint;
  /** Setup capital put in once (`capital` lines). */
  capital: bigint;
}

export interface ScanBooks {
  scanId: string;
  purpose: string;
  buyer?: string;
  revenue: Map<string, bigint>;
  cost: Map<string, bigint>;
  first: string;
}

export interface Totals {
  byAsset: AssetBooks[];
  /** Scans with a counted revenue line. */
  scans: number;
  buyers: string[];
  perScan: ScanBooks[];
  /** The latest `mode` line, if any. */
  mode: LedgerLine | null;
  rebalances: LedgerLine[];
  hasCapital: boolean;
}

const add = (m: Map<string, bigint>, k: string, v: bigint) => m.set(k, (m.get(k) ?? 0n) + v);

export function totalsOf(lines: LedgerLine[]): Totals {
  const assets = new Map<string, AssetBooks>();
  const scans = new Map<string, ScanBooks>();
  const counted = new Set<string>();
  const buyers = new Set<string>();
  let mode: LedgerLine | null = null;
  const rebalances: LedgerLine[] = [];
  let hasCapital = false;

  for (const l of lines) {
    const e = l.entry;
    if (e.type === "mode") mode = l;
    if (e.type === "rebalance") rebalances.push(l);
    if (e.type === "capital") hasCapital = true;
    if (l.excluded) continue;
    if (e.type === "revenue") {
      if (e.scanId) counted.add(e.scanId);
      if (e.counterparty?.account) buyers.add(e.counterparty.account);
    }
    if (!e.asset || !e.amount) continue;
    if (!["revenue", "cost", "refund", "capital"].includes(e.type)) continue;
    const a = assets.get(e.asset) ?? {
      asset: e.asset,
      revenue: 0n,
      cost: 0n,
      refund: 0n,
      capital: 0n,
    };
    a[e.type as "revenue" | "cost" | "refund" | "capital"] += BigInt(e.amount);
    assets.set(e.asset, a);

    if (e.scanId && (e.type === "revenue" || e.type === "cost")) {
      const s: ScanBooks = scans.get(e.scanId) ?? {
        scanId: e.scanId,
        purpose: "",
        revenue: new Map(),
        cost: new Map(),
        first: e.ts,
      };
      if (e.type === "revenue") {
        s.purpose = e.purpose;
        s.buyer = e.counterparty?.account;
        add(s.revenue, e.asset, BigInt(e.amount));
      } else add(s.cost, e.asset, BigInt(e.amount));
      scans.set(e.scanId, s);
    }
  }

  return {
    byAsset: [...assets.values()].sort((a, b) => a.asset.localeCompare(b.asset)),
    scans: counted.size,
    buyers: [...buyers].sort(),
    perScan: [...scans.values()].sort((a, b) => b.first.localeCompare(a.first)),
    mode,
    rebalances,
    hasCapital,
  };
}

export interface HederaBalance {
  hbar: bigint;
  /** Null when the account cannot take USDC (not associated, no automatic associations). */
  usdc: bigint | null;
}

/** An account's HBAR and USDC from the Mirror Node. */
export async function readBalance(lane: Lane, account: string): Promise<HederaBalance> {
  const books = BOOKS[lane];
  const res = await fetch(`${books.mirror}/api/v1/accounts/${account}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`The Mirror Node answered ${res.status}.`);
  const data = (await res.json()) as {
    balance: { balance: number; tokens: { token_id: string; balance: number }[] };
    max_automatic_token_associations?: number;
  };
  const usdc = data.balance.tokens.find((t) => t.token_id === books.usdc);
  // An account with automatic associations (-1 is unlimited) takes USDC whenever it is sent, so
  // no USDC row means a zero balance. Only without them is USDC "not held".
  const auto = (data.max_automatic_token_associations ?? 0) !== 0;
  return {
    hbar: BigInt(data.balance.balance),
    usdc: usdc ? BigInt(usdc.balance) : auto ? 0n : null,
  };
}

/** HashScan links for a ledger line's message and the topic. */
export const topicUrl = (lane: Lane, topicId: string) =>
  `https://hashscan.io/${lane}/topic/${topicId}`;
