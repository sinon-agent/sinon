import {
  type HederaNetwork,
  isHederaNetwork,
  type LedgerRecord,
  readLedger,
  readLedgerSince,
} from "@sinon/hedera";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { LedgerTotals, type TeamOf, teamAccountFilter } from "./ledger/summary.ts";
import { mcpRoutes } from "./mcp/routes.ts";
import { type GuardedPayDeps, guardedPayRoutes } from "./scans/guarded-pay.ts";
import { type ScanDeps, scanRoutes } from "./scans/routes.ts";
import { type VerdictDeps, verdictRoutes } from "./scans/verdict.ts";

export interface AppDeps {
  network: string;
  ledgerTopicId?: string;
  readLedger?: typeof readLedger;
  /** Reads only the ledger messages past a sequence; feeds the running summary totals. */
  readLedgerSince?: typeof readLedgerSince;
  /** Browser origins allowed to read the API (landing, console). Empty = same-origin only. */
  allowedOrigins?: string[];
  /**
   * Live team directory lookup (`createTeamDirectory(...).teamOf`), used by /v1/ledger/summary to
   * drop revenue paid by our own accounts even when the line has no `team` tag. Absent or a read
   * that fails falls back to the tag-only totals.
   */
  teamOf?: TeamOf;
  /** Scan API (quote, consent, scans, SSE, rescan). Off when absent. */
  scans?: ScanDeps;
  /** Verdict reads (ENS + Hedera gate) at GET /v1/verdict/:name. Off when absent. */
  verdict?: VerdictDeps;
  /** Demo guarded payment at POST /v1/demo/guarded-pay. Off when absent. */
  guardedPay?: GuardedPayDeps;
  /** Remote MCP endpoint at POST /mcp (served behind mcp.sinonai.xyz). Off when false or absent. */
  mcp?: boolean;
}

export function createApp(deps: AppDeps) {
  const app = new Hono();
  const read = deps.readLedger ?? readLedger;
  const readSince = deps.readLedgerSince ?? readLedgerSince;
  const allowed = deps.allowedOrigins ?? [];

  /**
   * Running totals for /v1/ledger/summary. Built once from sequence 0, then advanced by only the
   * new messages past `summaryLast` on each request, so a ledger longer than one page is still
   * summed in full without re-reading the whole topic. One in-flight fetch is shared so two
   * requests never fold the same new messages in twice.
   */
  const totals = new LedgerTotals();
  let summaryLast = 0;
  let refreshing: Promise<void> | null = null;
  const refreshTotals = (network: HederaNetwork, topicId: string): Promise<void> => {
    if (refreshing) return refreshing;
    refreshing = readSince({ network, topicId, afterSequence: summaryLast })
      .then(async ({ records, lastSequence }) => {
        const entries = records.map((r) => r.entry);
        // Drop revenue paid by our own accounts. A directory that cannot be read yields no filter,
        // so the fold stays on the tag-only exclusion rather than crashing.
        const isTeam = deps.teamOf ? await teamAccountFilter(entries, deps.teamOf) : null;
        totals.add(entries, isTeam ?? undefined);
        summaryLast = lastSequence;
      })
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  };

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
    await refreshTotals(network, deps.ledgerTopicId);
    return c.json({ network, topicId: deps.ledgerTopicId, lanes: totals.snapshot(lane) });
  });

  if (deps.scans) app.route("/", scanRoutes(deps.scans));
  if (deps.verdict) app.route("/", verdictRoutes(deps.verdict));
  if (deps.guardedPay) app.route("/", guardedPayRoutes(deps.guardedPay));

  // The MCP tools reach the routes above through this same app, so they reuse every rule the HTTP
  // layer enforces (consent, pricing, the x402 settle-first gate, rate limit, ledger).
  if (deps.mcp) app.route("/", mcpRoutes({ call: async (req) => app.fetch(req) }));

  return app;
}
