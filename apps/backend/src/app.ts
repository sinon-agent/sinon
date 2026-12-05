import { type HederaNetwork, isHederaNetwork, type LedgerRecord, readLedger } from "@sinon/hedera";
import { Hono } from "hono";
import { type ScanDeps, scanRoutes } from "./scans/routes.ts";

export interface AppDeps {
  network: string;
  ledgerTopicId?: string;
  readLedger?: typeof readLedger;
  /** Scan API (quote, consent, scans, SSE, rescan). Off when absent. */
  scans?: ScanDeps;
}

export function createApp(deps: AppDeps) {
  const app = new Hono();
  const read = deps.readLedger ?? readLedger;

  app.get("/health", (c) => c.json({ ok: true }));

  /** Ledger lines from the HCS topic via the Mirror Node, newest first. Source for the Treasury page. */
  app.get("/v1/ledger", async (c) => {
    if (!deps.ledgerTopicId || !isHederaNetwork(deps.network)) {
      return c.json({ error: "ledger topic not configured" }, 503);
    }
    const limit = Math.min(Number(c.req.query("limit") ?? 200) || 200, 1000);
    const network: HederaNetwork = deps.network;
    const records: LedgerRecord[] = await read({ network, topicId: deps.ledgerTopicId, limit });
    return c.json({ network, topicId: deps.ledgerTopicId, records });
  });

  if (deps.scans) app.route("/", scanRoutes(deps.scans));

  return app;
}
