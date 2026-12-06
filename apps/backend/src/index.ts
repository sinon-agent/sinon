import { serve } from "@hono/node-server";
import { createClient, createTeamDirectory, isHederaNetwork, writeLedger } from "@sinon/hedera";
import type { LedgerEntry } from "@sinon/shared";
import { createSeller } from "@sinon/x402";
import type { Address } from "viem";
import { fetchWellKnown, mirrorAccountKey } from "./ajax/consent.ts";
import { createRateLimit } from "./ajax/rate-limit.ts";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { x402Gate } from "./payments/x402-gate.ts";
import { AGENT_LIMITS, PROBE_PROMPTS } from "./router/agents.ts";
import { evmPayer } from "./router/evm-payer.ts";
import { createModelRouter } from "./router/model-router.ts";
import { createGuardedPayer, type TargetName } from "./scans/guarded-pay.ts";
import { createVerdictPublisher } from "./scans/publish-verdict.ts";
import { createRunner } from "./scans/runner.ts";
import { sqliteStore } from "./scans/sqlite-store.ts";
import { eventHub, memoryStore, type ScanStore } from "./scans/store.ts";
import { createEnsReader, createGateReader } from "./scans/verdict.ts";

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

/**
 * Live team account list from the registry topic (cache 5 min). Used to drop revenue from our own
 * accounts in the summary and to tag new revenue lines. Off (tag-only) without the topic id.
 */
const teamDirectory = config.teamRegistryTopicId
  ? createTeamDirectory({ network, topicId: config.teamRegistryTopicId })
  : undefined;

/**
 * Scans persist to SQLite when SCAN_DB_PATH is set (survives a restart), otherwise they live in
 * memory. The SQLite store needs the `--experimental-sqlite` flag on the node process.
 */
const store: ScanStore = process.env.SCAN_DB_PATH
  ? sqliteStore(process.env.SCAN_DB_PATH)
  : memoryStore();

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
    ...(ledger ? { ledger } : {}),
    buyer: {
      ...(config.helenAccountId ? { sellerAccount: config.helenAccountId } : {}),
      allowPrivateTargets: config.allowPrivateTargets,
    },
  },
  publish,
);

/** Verdict reads: the ENS verdict from Sepolia (when an RPC is set) plus the live Hedera gate. */
const gateReader = createGateReader(network);
const ensReader = createEnsReader(config.publish.ethRpcUrl);

/** The guarded-pay demo. Off without the Achilles-Buyer spender key; then the endpoint answers 503. */
const guardedPayer = createGuardedPayer({
  network,
  buyerPrivateKey: config.demo.achillesBuyerPrivateKey,
  walletAddress: config.demo.guardedWallet,
  tokenAddress: config.demo.tokenAddress,
  amount: config.demo.amount,
  evmRpcUrl: config.demo.evmRpcUrl,
});
const guardedTargets: Partial<Record<TargetName, Address>> = {};
if (config.demo.achillesSeller)
  guardedTargets["achilles-seller"] = config.demo.achillesSeller as Address;
if (config.demo.verifiedSeller) guardedTargets.verified = config.demo.verifiedSeller as Address;
/** The hard hourly cap across all callers, keyed by a constant so every call shares one budget. */
const guardedPayGlobal = createRateLimit({
  limit: config.demo.maxPerHour,
  windowMs: 60 * 60 * 1000,
});

const app = createApp({
  network,
  ledgerTopicId: config.ledgerTopicId,
  allowedOrigins: config.allowedOrigins,
  mcp: config.mcpEnabled,
  ...(teamDirectory ? { teamOf: teamDirectory.teamOf } : {}),
  verdict: {
    gate: gateReader ? gateReader.read : null,
    ...(gateReader ? { registryUrl: gateReader.registryUrl } : {}),
    ...(ensReader ? { ens: ensReader } : {}),
  },
  guardedPay: {
    network,
    targets: guardedTargets,
    ...(guardedPayer ? { pay: guardedPayer } : {}),
    rateLimit: createRateLimit({ limit: config.rateLimitPerHour, windowMs: 60 * 60 * 1000 }),
    globalLimit: () => guardedPayGlobal("guarded-pay"),
    trustProxy: config.demo.trustProxy,
  },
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
      wellKnown: fetchWellKnown({ allowPrivateTargets: config.allowPrivateTargets }),
      now: () => new Date(),
    },
    runner,
    modelRouter,
    ...(payments ? { payments } : {}),
    ...(ledger ? { ledger } : {}),
    ...(teamDirectory ? { teamOf: teamDirectory.teamOf } : {}),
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
