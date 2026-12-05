import { serve } from "@hono/node-server";
import { createClient, isHederaNetwork, writeLedger } from "@sinon/hedera";
import type { LedgerEntry } from "@sinon/shared";
import { createSeller } from "@sinon/x402";
import { fetchWellKnown, mirrorAccountKey } from "./ajax/consent.ts";
import { createRateLimit } from "./ajax/rate-limit.ts";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { x402Gate } from "./payments/x402-gate.ts";
import { AGENT_LIMITS, PROBE_PROMPTS } from "./router/agents.ts";
import { createModelRouter } from "./router/model-router.ts";
import type { ScanRunner } from "./scans/routes.ts";
import { eventHub, memoryStore } from "./scans/store.ts";

if (!isHederaNetwork(config.hederaNetwork))
  throw new Error(`unsupported HEDERA_NETWORK ${config.hederaNetwork}`);
const network = config.hederaNetwork;

/** Replaced by the Agamemnon workflow (D2). Until then a paid scan fails loudly instead of faking a verdict. */
const notWired: ScanRunner = async () => {
  throw new Error("scan runner not wired yet (D2)");
};

const operator = process.env.HEDERA_ACCOUNT_ID;
const operatorKey = process.env.HEDERA_PRIVATE_KEY;

/** Scan payments go to the Revenue Wallet; without it POST /v1/scans answers 503. */
const payments = operator
  ? x402Gate({
      network,
      payTo: operator,
      seller: createSeller({ network, facilitatorUrl: process.env.BLOCKY402_URL }),
    })
  : undefined;

const hcs =
  operator && operatorKey && config.ledgerTopicId
    ? createClient({ network, accountId: operator, privateKey: operatorKey })
    : undefined;
const ledger = hcs
  ? async (entry: LedgerEntry) => {
      await writeLedger(hcs, network, config.ledgerTopicId as string, entry);
    }
  : undefined;

const store = memoryStore();
const app = createApp({
  network,
  ledgerTopicId: config.ledgerTopicId,
  scans: {
    store,
    hub: eventHub(store),
    network,
    prices: {
      asset: config.priceAsset,
      network,
      base: config.prices,
      targetCalls: { quick: 1, deep: 3, "premium-report": 0 },
      quoteTtlMs: config.quoteTtlMs,
    },
    consent: {
      accountKey: mirrorAccountKey(network),
      wellKnown: fetchWellKnown(),
      now: () => new Date(),
    },
    runner: notWired,
    ...(payments ? { payments } : {}),
    ...(ledger ? { ledger } : {}),
    rateLimit: createRateLimit({ limit: config.rateLimitPerHour, windowMs: 60 * 60 * 1000 }),
    ...(config.helenUrl
      ? { mission: { seller: config.helenUrl, budget: config.missionBudget } }
      : {}),
    allowPrivateTargets: config.allowPrivateTargets,
  },
});

serve(
  { fetch: app.fetch, port: config.port, hostname: process.env.HOST ?? "127.0.0.1" },
  (info) => {
    console.log(`sinon backend on :${info.port} (${network})`);
  },
);
/** Unpaid start-up probe: logs a quote per agent from each provider. Never pays. */
const probeRouter = createModelRouter(
  {
    ...config.inference,
    dev: undefined,
    agents: AGENT_LIMITS,
    lane: config.hederaNetwork === "hedera:mainnet" ? "mainnet" : "testnet",
  },
  {
    getScan: async () => null,
    pay: async () => {
      throw new Error("probe never pays");
    },
    ledger: async () => {},
  },
);
probeRouter
  .probe(PROBE_PROMPTS)
  .then((results) => console.log("inference probe", JSON.stringify(results)))
  .catch((err) => console.error("inference probe failed", err));
