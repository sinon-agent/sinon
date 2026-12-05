// The Treasury's books: Sinon's HCS ledger topic, read straight from the public Mirror Node, so every
// figure can be checked message by message without trusting Sinon's backend. Totals follow the
// backend's /v1/ledger/summary rules (a revenue line from a team account, `counterparty.team`, is
// listed but never counted) and docs/accounts.md: money from Sinon's own accounts (Helen, Achilles,
// the canary) is ours, so it is listed but never counted as revenue either.

import { LedgerEntry } from "@sinon/shared";

export type Lane = "testnet" | "mainnet";

export interface LaneBooks {
  mirror: string;
  /** The `sinon-ledger` topic, or null where the lane is not live yet. */
  topicId: string | null;
  /** Hedera accounts that hold Sinon's money on this lane (docs/accounts.md). */
  wallets: { role: string; account: string | null; note?: string }[];
  usdc: string;
  /** Sinon's own accounts on this lane (docs/accounts.md): never a buyer. */
  own: Record<string, string>;
}

export const BOOKS: Record<Lane, LaneBooks> = {
  testnet: {
    mirror: "https://testnet.mirrornode.hedera.com",
    topicId: "0.0.11740219",
    wallets: [
      { role: "Revenue Wallet", account: "0.0.11740197" },
      { role: "Profit Vault", account: null, note: "Not published in docs/accounts.md yet." },
    ],
    usdc: "0.0.429274",
    own: {
      "0.0.11740197": "Sinon",
      "0.0.11740244": "Helen",
      "0.0.11740245": "Achilles-Seller",
      "0.0.11740246": "Achilles-Buyer",
      "0.0.11740248": "Canary",
    },
  },
  mainnet: {
    mirror: "https://mainnet-public.mirrornode.hedera.com",
    topicId: null,
    wallets: [
      { role: "Revenue Wallet", account: null, note: "Created after the testnet flow is proven." },
      { role: "Profit Vault", account: null, note: "Not published in docs/accounts.md yet." },
    ],
    usdc: "0.0.456858",
    own: {},
  },
};

export interface LedgerLine {
  seq: number;
  /** Consensus timestamp, `seconds.nanos`. */
  at: string;
  entry: LedgerEntry;
  /** Why a revenue line is not counted: a team account, or one of Sinon's own. Null when counted. */
  excluded: string | null;
}

export interface Ledger {
  lines: LedgerLine[];
  /** Messages on the topic that are not ledger entries; shown as a count, never guessed at. */
  skipped: number;
}

interface MirrorMessages {
  messages: { sequence_number: number; consensus_timestamp: string; message: string }[];
  links: { next: string | null };
}

const decode = (b64: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));

/** Every message on the lane's ledger topic, oldest first. */
export async function readLedger(lane: Lane): Promise<Ledger> {
  const books = BOOKS[lane];
  if (!books.topicId) throw new Error(`The ${lane} ledger topic is not live yet.`);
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
      const own = books.own[payer];
      lines.push({
        seq: m.sequence_number,
        at: m.consensus_timestamp,
        entry: ok.data,
        excluded:
          ok.data.type !== "revenue"
            ? null
            : ok.data.counterparty?.team
              ? "team, not counted"
              : own
                ? `Sinon's own (${own}), not counted`
                : null,
      });
    }
    next = data.links.next;
  }
  return { lines, skipped };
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
  usdc: bigint | null;
}

/** An account's HBAR and USDC from the Mirror Node. */
export async function readBalance(lane: Lane, account: string): Promise<HederaBalance> {
  const books = BOOKS[lane];
  const res = await fetch(`${books.mirror}/api/v1/accounts/${account}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`The Mirror Node answered ${res.status}.`);
  const data = (await res.json()) as {
    balance: { balance: number; tokens: { token_id: string; balance: number }[] };
  };
  const usdc = data.balance.tokens.find((t) => t.token_id === books.usdc);
  return {
    hbar: BigInt(data.balance.balance),
    usdc: usdc ? BigInt(usdc.balance) : null,
  };
}

/** HashScan links for a ledger line's message and the topic. */
export const topicUrl = (lane: Lane, topicId: string) =>
  `https://hashscan.io/${lane}/topic/${topicId}`;
