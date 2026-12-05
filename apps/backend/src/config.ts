/** Reads required environment once at start. Missing values fail loudly instead of defaulting. */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing env ${name}, see apps/backend/.env.example`);
  return value;
}

const atomic = (name: string, fallback: string) => BigInt(process.env[name] ?? fallback);

export const config = {
  port: Number(process.env.PORT ?? 8787),
  hederaNetwork: required("HEDERA_NETWORK"),
  ledgerTopicId: process.env.LEDGER_TOPIC_ID,
  /** Browser origins allowed to read the API (landing, console). Comma-separated. */
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  /** Token scans are priced in, as the Hedera token id (USDC). */
  priceAsset: process.env.PRICE_ASSET ?? "0.0.429274",
  prices: {
    quick: atomic("PRICE_QUICK", "250000"),
    deep: atomic("PRICE_DEEP", "3000000"),
    "premium-report": atomic("PRICE_PREMIUM_REPORT", "1000000"),
  },
  quoteTtlMs: Number(process.env.QUOTE_TTL_MS ?? 300000),
  rateLimitPerHour: Number(process.env.RATE_LIMIT_PER_TARGET_HOUR ?? 30),
  helenUrl: process.env.HELEN_URL,
  missionBudget: process.env.MISSION_BUDGET ?? "100000",
  allowPrivateTargets: process.env.ALLOW_PRIVATE_TARGETS === "true",
  /** Hedera test buyer that funds the one legitimate purchase Patroclus then replays. */
  patroclus: {
    accountId: process.env.PATROCLUS_ACCOUNT_ID,
    privateKey: process.env.PATROCLUS_PRIVATE_KEY,
    /** Asset ids the buyer will pay a target, in order of preference. USDC first, then HBAR. */
    assets: (process.env.PATROCLUS_ASSETS ?? `${process.env.PRICE_ASSET ?? "0.0.429274"},0.0.0`)
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean),
    /** Emergency cap on one test purchase, atomic units, per asset. */
    maxPerPayment: process.env.PATROCLUS_MAX_PER_PAYMENT ?? "100000000",
    replays: Number(process.env.PATROCLUS_REPLAYS ?? 3),
  },
  /** Optional: publish the report hash to HCS and the verdict to ENS after a scan. Off when blank. */
  publish: {
    reportsTopicId: process.env.REPORTS_TOPIC_ID,
    ethRpcUrl: process.env.ETH_RPC_URL,
    calchasPrivateKey: process.env.CALCHAS_PRIVATE_KEY,
    ensUserRegistry: process.env.ENS_USER_REGISTRY,
    ensVerdictResolver: process.env.ENS_VERDICT_RESOLVER,
    ensTeamOwner: process.env.ENS_TEAM_OWNER,
  },
  inference: {
    baseUrls: [
      process.env.INFERENCE_BASE_URL ?? "https://agent402.tools/v1/metered",
      ...(process.env.INFERENCE_FALLBACK_URLS ?? "").split(",").filter(Boolean),
    ],
    /** Share of a scan payment that inference may spend, in basis points. */
    budgetBps: Number(process.env.INFERENCE_BUDGET_BPS ?? 1000),
    maxPerCall: BigInt(process.env.INFERENCE_MAX_PER_CALL ?? "100000"),
    maxPerDay: BigInt(process.env.INFERENCE_MAX_PER_DAY ?? "5000000"),
    privateKey: process.env.INFERENCE_PRIVATE_KEY,
    dev: process.env.DEV_INFERENCE_URL
      ? {
          url: process.env.DEV_INFERENCE_URL,
          apiKey: process.env.DEV_INFERENCE_KEY ?? "",
          model: process.env.DEV_INFERENCE_MODEL ?? "anthropic/claude-haiku-4.5",
        }
      : undefined,
  },
} as const;
