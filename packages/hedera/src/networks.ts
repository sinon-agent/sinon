export type HederaNetwork = "hedera:testnet" | "hedera:mainnet";

const short = (network: HederaNetwork) => (network === "hedera:mainnet" ? "mainnet" : "testnet");

export function mirrorNodeUrl(network: HederaNetwork): string {
  return `https://${short(network)}.mirrornode.hedera.com`;
}

export function hashscanTx(network: HederaNetwork, txId: string): string {
  return `https://hashscan.io/${short(network)}/transaction/${txId}`;
}

export function hashscanTopic(network: HederaNetwork, topicId: string): string {
  return `https://hashscan.io/${short(network)}/topic/${topicId}`;
}

export function isHederaNetwork(value: string): value is HederaNetwork {
  return value === "hedera:testnet" || value === "hedera:mainnet";
}
