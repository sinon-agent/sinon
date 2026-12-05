import { z } from "zod";

/** Amounts are bigint in the token's smallest unit, carried as decimal strings. Never floats. */
export const AtomicAmount = z
  .string()
  .regex(/^\d+$/, "atomic amount must be a non-negative integer string");
export type AtomicAmount = z.infer<typeof AtomicAmount>;

/** CAIP-2 style network ids used by x402. */
export const Network = z.enum([
  "hedera:testnet",
  "hedera:mainnet",
  "eip155:8453", // Base
  "eip155:42161", // Arbitrum, bridge hop only
  "eip155:11155111", // Sepolia, ENS
  "eip155:1", // Ethereum, ENS
]);
export type Network = z.infer<typeof Network>;

export const Lane = z.enum(["testnet", "mainnet"]);
export type Lane = z.infer<typeof Lane>;
