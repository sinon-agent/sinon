import { createHash } from "node:crypto";

/** HCS-14 canonical agent data: exactly these six fields feed the identifier hash. */
export interface Hcs14AgentData {
  registry: string;
  name: string;
  version: string;
  protocol: string;
  nativeId: string;
  skills: number[];
}

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = `1${out}`;
  }
  return out;
}

/**
 * Deterministic HCS-14 AID (`uaid:aid:<base58(sha384(canonical json))>;...`). Matches the HOL
 * standards SDK byte for byte (its key order and default params), checked by test vectors.
 */
export function createAid(agent: Hcs14AgentData, uid = "0"): string {
  for (const key of ["registry", "name", "version", "protocol", "nativeId"] as const) {
    if (!agent[key]?.trim()) throw new Error(`HCS-14 field ${key} is required`);
  }
  // Key order is part of the hash: skills, name, nativeId, protocol, registry, version.
  const canonical = {
    skills: [...agent.skills].sort((a, b) => a - b),
    name: agent.name.trim(),
    nativeId: agent.nativeId.trim(),
    protocol: agent.protocol.toLowerCase().trim(),
    registry: agent.registry.toLowerCase().trim(),
    version: agent.version.trim(),
  };
  const hash = createHash("sha384").update(JSON.stringify(canonical), "utf8").digest();
  const params = [`uid=${uid}`, `registry=${canonical.registry}`, `nativeId=${canonical.nativeId}`];
  return `uaid:aid:${base58(hash)};${params.join(";")}`;
}

/** Sinon's identity: an MCP tool provider for security and trust, keyed to its ERC-8004 account. */
export function sinonAgentData(chainId: number, evmAddress: string): Hcs14AgentData {
  return {
    registry: "erc-8004",
    name: "Sinon",
    version: "1.0.0",
    protocol: "mcp",
    nativeId: `eip155:${chainId}:${evmAddress}`,
    // 13 security monitoring, 15 fraud detection, 21 tool provider, 33 blockchain, 39 trust attestation
    skills: [13, 15, 21, 33, 39],
  };
}
