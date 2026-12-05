import type { HederaNetwork } from "@sinon/hedera";

export const HBAR = "0.0.0";

export const USDC: Record<HederaNetwork, string> = {
  "hedera:testnet": "0.0.429274",
  "hedera:mainnet": "0.0.456858",
};

export const USDC_DECIMALS = 6;

export const BLOCKY402_URL: Record<HederaNetwork, string> = {
  "hedera:testnet": "https://api.testnet.blocky402.com",
  "hedera:mainnet": "https://api.blocky402.com",
};
