import type { Client } from "@hiero-ledger/sdk";
import { z } from "zod";
import { submitJson, type WrittenEntry } from "./ledger.ts";
import { type HederaNetwork, mirrorFetch, mirrorNodeUrl } from "./networks.ts";

/**
 * The accounts the team holds keys for, published on the public registry topic (the one with
 * the agent card). Only Sinon's key can submit there, so the list cannot be forged. Money these
 * accounts pay Sinon is ours and never counts as revenue. Nothing is hardcoded: a new test
 * account is added by publishing a new message, and readers pick it up live.
 */
export const TeamAccounts = z.object({
  v: z.literal(1),
  type: z.literal("team-accounts"),
  network: z.string(),
  accounts: z
    .array(z.string().regex(/^0\.0\.\d+$/))
    .min(1)
    .max(40),
  ts: z.iso.datetime(),
});
export type TeamAccounts = z.infer<typeof TeamAccounts>;

/** Tag for a payer the team controls. */
export const TEAM = "sinon";
/**
 * Tag when the list could not be read. Readers skip any tagged line, so an unread list makes
 * revenue under-count, never over-count.
 */
export const TEAM_UNVERIFIED = "unverified";

export async function publishTeamAccounts(
  client: Client,
  network: HederaNetwork,
  topicId: string,
  entry: TeamAccounts,
): Promise<WrittenEntry> {
  return submitJson(client, network, topicId, TeamAccounts.parse(entry));
}

/** The latest valid team list for `network` on the topic, or null when none can be read. */
export async function readTeamAccounts(
  network: HederaNetwork,
  topicId: string,
  doFetch: typeof fetch = mirrorFetch(),
): Promise<{ accounts: string[]; sequenceNumber: number } | null> {
  const res = await doFetch(
    `${mirrorNodeUrl(network)}/api/v1/topics/${topicId}/messages?order=desc&limit=25`,
  );
  if (!res.ok) return null;
  const page = (await res.json()) as { messages: { sequence_number: number; message: string }[] };
  for (const m of page.messages) {
    try {
      const parsed = TeamAccounts.safeParse(
        JSON.parse(Buffer.from(m.message, "base64").toString("utf8")),
      );
      if (parsed.success && parsed.data.network === network) {
        return { accounts: parsed.data.accounts, sequenceNumber: m.sequence_number };
      }
    } catch {
      // not JSON
    }
  }
  return null;
}

export interface TeamDirectoryOptions {
  network: HederaNetwork;
  /** The registry topic that carries the agent card and the team list. */
  topicId: string;
  /** How long a read list is reused before the Mirror Node is asked again. */
  ttlMs?: number;
  fetch?: typeof fetch;
  now?: () => number;
}

/**
 * Reads the team list live (cached for `ttlMs`) and answers, for a payer, the tag to put in
 * `counterparty.team`: `sinon` for our accounts, undefined for anyone else, and `unverified`
 * when the list cannot be read, so an outage never turns our own payment into revenue.
 */
export function createTeamDirectory(opts: TeamDirectoryOptions) {
  const ttl = opts.ttlMs ?? 5 * 60_000;
  const now = opts.now ?? Date.now;
  let cached: { accounts: Set<string>; at: number } | null = null;

  async function accounts(): Promise<Set<string> | null> {
    if (cached && now() - cached.at < ttl) return cached.accounts;
    const read = await readTeamAccounts(opts.network, opts.topicId, opts.fetch).catch(() => null);
    if (!read) return null;
    cached = { accounts: new Set(read.accounts), at: now() };
    return cached.accounts;
  }

  return {
    async teamOf(account: string | undefined): Promise<string | undefined> {
      if (!account) return undefined;
      const list = await accounts();
      if (!list) return TEAM_UNVERIFIED;
      return list.has(account) ? TEAM : undefined;
    },
  };
}
