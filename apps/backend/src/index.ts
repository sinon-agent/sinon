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
import { evmPayer } from "./router/evm-payer.ts";
import { createModelRouter } from "./router/model-router.ts";
import { createVerdictPublisher } from "./scans/publish-verdict.ts";
import { createRunner } from "./scans/runner.ts";
import { eventHub, memoryStore } from "./scans/store.ts";

if (!isHederaNetwork(config.hederaNetwork))
  throw new Error(`unsupported HEDERA_NETWORK ${config.hederaNetwork}`);
const network = config.hederaNetwork;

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

const payer = config.inference.privateKey ? evmPayer(config.inference.privateKey) : undefined;
/** The only code that pays for inference. Without a wallet key it can still quote, never pay. */
const modelRouter = createModelRouter(
  {
    ...config.inference,
    agents: AGENT_LIMITS,
    lane: network === "hedera:mainnet" ? "mainnet" : "testnet",
  },
  {
    getScan: (id) => store.get(id),
    pay: async (required) => {
      if (!payer) throw new Error("INFERENCE_PRIVATE_KEY not set, cannot pay for inference");
      return payer.pay(required);
    },
    ledger: async (entry) => {
      if (ledger) await ledger(entry);
      else console.log("ledger (not written, no HCS client)", JSON.stringify(entry));
    },
  },
);

const publish = createVerdictPublisher({
  network,
  ...(hcs ? { hcs } : {}),
  reportsTopicId: config.publish.reportsTopicId,
  ethRpcUrl: config.publish.ethRpcUrl,
  calchasPrivateKey: config.publish.calchasPrivateKey,
  ensUserRegistry: config.publish.ensUserRegistry,
  ensVerdictResolver: config.publish.ensVerdictResolver,
  ensTeamOwner: config.publish.ensTeamOwner,
});
const runner = createRunner(
  {
    network,
    accountId: config.patroclus.accountId,
    privateKey: config.patroclus.privateKey,
    assets: config.patroclus.assets,
    maxPerPayment: config.patroclus.maxPerPayment,
    replays: config.patroclus.replays,
  },
  publish,
);

const app = createApp({
  network,
  ledgerTopicId: config.ledgerTopicId,
  allowedOrigins: config.allowedOrigins,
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
    runner,
    modelRouter,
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
modelRouter
  .probe(PROBE_PROMPTS)
  .then((results) => console.log("inference probe", JSON.stringify(results)))
  .catch((err) => console.error("inference probe failed", err));
