import type { Client } from "@hiero-ledger/sdk";
import { z } from "zod";
import { submitJson, type WrittenEntry } from "./ledger.ts";
import { type HederaNetwork, mirrorFetch, mirrorNodeUrl } from "./networks.ts";

/**
 * Sinon's agent card, published on a public HCS topic so other agents can discover it from Hedera
 * alone: what it sells, how to reach and pay it, and where its identity and books live.
 */
export const AgentCard = z.object({
  v: z.literal(1),
  type: z.literal("agent-card"),
  name: z.string(),
  description: z.string().max(200),
  uaid: z.string().startsWith("uaid:"),
  ens: z.string().endsWith(".eth"),
  erc8004: z.object({ registry: z.string(), agentId: z.number().int().nonnegative() }),
  endpoints: z.object({ mcp: z.url(), web: z.url() }),
  payment: z.object({
    protocol: z.literal("x402"),
    scheme: z.literal("exact"),
    networks: z.array(z.string()).min(1),
    payTo: z.record(z.string(), z.string()),
  }),
  services: z.array(z.object({ id: z.string(), ai: z.boolean(), from: z.string() })).min(1),
  hedera: z.object({ account: z.string(), ledgerTopic: z.string(), reportsTopic: z.string() }),
  ts: z.iso.datetime(),
});
export type AgentCard = z.infer<typeof AgentCard>;

export async function publishAgentCard(
  client: Client,
  network: HederaNetwork,
  topicId: string,
  card: AgentCard,
): Promise<WrittenEntry> {
  return submitJson(client, network, topicId, AgentCard.parse(card));
}

/** The latest valid card on the topic, or null. Older or malformed messages are ignored. */
export async function readAgentCard(
  network: HederaNetwork,
  topicId: string,
  doFetch: typeof fetch = mirrorFetch(),
): Promise<{ card: AgentCard; sequenceNumber: number } | null> {
  const res = await doFetch(
    `${mirrorNodeUrl(network)}/api/v1/topics/${topicId}/messages?order=desc&limit=25`,
  );
  if (!res.ok) return null;
  const page = (await res.json()) as { messages: { sequence_number: number; message: string }[] };
  for (const m of page.messages) {
    try {
      const parsed = AgentCard.safeParse(
        JSON.parse(Buffer.from(m.message, "base64").toString("utf8")),
      );
      if (parsed.success) return { card: parsed.data, sequenceNumber: m.sequence_number };
    } catch {
      // not JSON
    }
  }
  return null;
}
