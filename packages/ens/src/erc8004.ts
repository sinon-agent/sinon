import type { Address } from "viem";

export const ERC8004_IDENTITY_REGISTRY: Record<number, Address> = {
  1: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  11155111: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
};

export const ERC8004_ABI = [
  {
    name: "register",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ name: "agentId", type: "uint256" }],
  },
  {
    name: "setAgentURI",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "newURI", type: "string" },
    ],
    outputs: [],
  },
  {
    name: "tokenURI",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ type: "string" }],
  },
  {
    name: "ownerOf",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "tokenId", type: "uint256" }],
    outputs: [{ type: "address" }],
  },
  {
    name: "Registered",
    type: "event",
    inputs: [
      { name: "agentId", type: "uint256", indexed: true },
      { name: "agentURI", type: "string", indexed: false },
      { name: "owner", type: "address", indexed: true },
    ],
  },
] as const;

export interface SinonRegistrationInput {
  agentId: bigint;
  chainId: number;
  ensName: string;
  mcpEndpoint: string;
  webEndpoint: string;
  hederaAccount: string;
  evmAddress: Address;
  /** HCS-14 universal agent id, advertised as a DID service. */
  uaid?: string;
}

/** The ERC-8004 registration file (registration-v1) that the agentURI points to. */
export function sinonRegistrationFile(input: SinonRegistrationInput) {
  const registry = ERC8004_IDENTITY_REGISTRY[input.chainId];
  if (!registry) throw new Error(`no ERC-8004 registry known for chain ${input.chainId}`);
  return {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: "Sinon",
    description:
      "Automated red team for AI agents that hold money. Sinon attacks an agent its owner consented to, proves findings onchain (Hedera Mirror Node evidence), and publishes the verdict under sinonai.eth. Paid per scan over x402 in USDC on Hedera.",
    image: "",
    services: [
      { name: "web", endpoint: input.webEndpoint },
      { name: "MCP", endpoint: input.mcpEndpoint },
      { name: "ENS", endpoint: input.ensName, version: "v2" },
      { name: "agentWallet", endpoint: `eip155:${input.chainId}:${input.evmAddress}` },
      { name: "agentWallet", endpoint: `hedera:testnet:${input.hederaAccount}` },
      ...(input.uaid ? [{ name: "DID", endpoint: input.uaid, version: "hcs-14" }] : []),
    ],
    x402Support: true,
    active: true,
    registrations: [
      { agentId: Number(input.agentId), agentRegistry: `eip155:${input.chainId}:${registry}` },
    ],
    supportedTrust: [],
  };
}

// btoa/atob over UTF-8 bytes, so this runs in browsers as well as Node.
function base64FromUtf8(text: string): string {
  let binary = "";
  for (const b of new TextEncoder().encode(text)) binary += String.fromCharCode(b);
  return btoa(binary);
}

function utf8FromBase64(b64: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
}

export function toDataUri(json: unknown): string {
  return `data:application/json;base64,${base64FromUtf8(JSON.stringify(json))}`;
}

export function fromDataUri(uri: string): unknown {
  const prefix = "data:application/json;base64,";
  if (!uri.startsWith(prefix)) throw new Error("not a base64 JSON data URI");
  return JSON.parse(utf8FromBase64(uri.slice(prefix.length)));
}
