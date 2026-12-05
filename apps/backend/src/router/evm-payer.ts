import { x402Client } from "@x402/core/client";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";
import type { RouterDeps } from "./model-router.ts";

/**
 * Signs x402 payments from the Inference Wallet on Base. One ECDSA key: the EVM alias of Sinon's
 * Hedera account is the Inference Wallet address. The client's default spend controls stay on as
 * the last brake behind the router's own budget checks.
 */
export function evmPayer(privateKey: string): { address: string; pay: RouterDeps["pay"] } {
  const hex = (privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`) as `0x${string}`;
  const account = privateKeyToAccount(hex);
  const client = registerExactEvmScheme(new x402Client(), { signer: account });
  return {
    address: account.address,
    pay: async (paymentRequired) =>
      encodePaymentSignatureHeader(await client.createPaymentPayload(paymentRequired)),
  };
}
