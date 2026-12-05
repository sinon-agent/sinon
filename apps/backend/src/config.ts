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
} as const;
