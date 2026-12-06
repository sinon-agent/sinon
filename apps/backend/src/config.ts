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
  /** Registry topic that carries the live team account list. Off (tag-only totals) when blank. */
  teamRegistryTopicId: process.env.TEAM_REGISTRY_TOPIC_ID,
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
  /** Serve the remote MCP endpoint (POST /mcp) from this process. On unless set to "false". */
  mcpEnabled: process.env.MCP_ENABLED !== "false",
  rateLimitPerHour: Number(process.env.RATE_LIMIT_PER_TARGET_HOUR ?? 30),
  helenUrl: process.env.HELEN_URL,
  /** Mission budget for buyer scans, atomic units of PRICE_ASSET. Keep it below Helen's 402 price. */
  missionBudget: process.env.MISSION_BUDGET ?? "20000",
  /** Helen's Hedera account: Diomedes reads payments to it and its refunds. Buyer scans refuse without it. */
  helenAccountId: process.env.HELEN_ACCOUNT_ID,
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
  /**
   * Hedera gate demo (D13): a buyer agent pays through SinonGuardedWallet so the console can show
   * a blocked payment (unverified target) against an allowed one. Testnet only. Off without the
   * Achilles-Buyer spender key; the registry and wallet addresses are constants in @sinon/ens.
   */
  demo: {
    achillesBuyerPrivateKey: process.env.ACHILLES_BUYER_PRIVATE_KEY,
    achillesBuyerAccountId: process.env.ACHILLES_BUYER_ACCOUNT_ID,
    /** The vulnerable seller the registry marks unsafe; the blocked case. Defaults to the testnet
     * Achilles-Seller EVM address (docs/accounts.md). */
    achillesSeller:
      process.env.ACHILLES_SELLER_ADDRESS ?? "0xca5f37b0957520461a59c3d54b615cf9de7addae",
    /** A seller the registry marks as a valid pass; the allowed case. */
    verifiedSeller: process.env.VERIFIED_SELLER_ADDRESS,
    /** A hard hourly cap across all callers so the wallet cannot be drained before the demo. */
    maxPerHour: Number(process.env.GUARDED_PAY_MAX_PER_HOUR ?? 8),
    /** Trust `x-forwarded-for` for the caller's address; only true behind a proxy we own. */
    trustProxy: process.env.TRUST_PROXY === "true",
    /** Optional overrides; each falls back to the gate constant or USDC default. */
    guardedWallet: process.env.GUARDED_WALLET_ADDRESS,
    tokenAddress: process.env.DEMO_TOKEN_ADDRESS,
    amount: process.env.DEMO_PAY_AMOUNT,
    evmRpcUrl: process.env.HEDERA_EVM_RPC_URL,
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
