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
} as const;
