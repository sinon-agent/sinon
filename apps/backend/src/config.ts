/** Reads required environment once at start. Missing values fail loudly instead of defaulting. */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing env ${name}, see apps/backend/.env.example`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 8787),
  hederaNetwork: required("HEDERA_NETWORK"),
  ledgerTopicId: process.env.LEDGER_TOPIC_ID,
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
