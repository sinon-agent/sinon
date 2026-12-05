import { type HederaNetwork, isHederaNetwork, type LedgerRecord, readLedger } from "@sinon/hedera";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { summarizeRecords } from "./ledger/summary.ts";
import { type ScanDeps, scanRoutes } from "./scans/routes.ts";

export interface AppDeps {
  network: string;
  ledgerTopicId?: string;
  readLedger?: typeof readLedger;
  /** Browser origins allowed to read the API (landing, console). Empty = same-origin only. */
  allowedOrigins?: string[];
  /** Scan API (quote, consent, scans, SSE, rescan). Off when absent. */
  scans?: ScanDeps;
}

export function createApp(deps: AppDeps) {
  const app = new Hono();
  const read = deps.readLedger ?? readLedger;
  const allowed = deps.allowedOrigins ?? [];

  if (allowed.length > 0) {
    app.use(
      "*",
      cors({ origin: (origin) => (allowed.includes(origin) ? origin : null), credentials: false }),
    );
  }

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

  /** Totals for the Treasury and landing: scans, revenue, cost and refund per lane and asset. */
  app.get("/v1/ledger/summary", async (c) => {
    if (!deps.ledgerTopicId || !isHederaNetwork(deps.network)) {
      return c.json({ error: "ledger topic not configured" }, 503);
    }
    const laneParam = c.req.query("lane");
    const lane = laneParam === "testnet" || laneParam === "mainnet" ? laneParam : undefined;
    const network: HederaNetwork = deps.network;
    const records: LedgerRecord[] = await read({
      network,
      topicId: deps.ledgerTopicId,
      limit: 1000,
    });
    return c.json({ network, topicId: deps.ledgerTopicId, lanes: summarizeRecords(records, lane) });
  });

  if (deps.scans) app.route("/", scanRoutes(deps.scans));

  return app;
}
