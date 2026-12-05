// Amounts as the backend carries them: atomic strings in the asset's smallest unit, never floats.

const LEDGER = process.env.NEXT_PUBLIC_HEDERA_NETWORK === "mainnet" ? "mainnet" : "testnet";

/** HBAR (`0.0.0`) has 8 decimals; USDC on Hedera has 6. */
export const decimalsOf = (asset: string) => (asset === "0.0.0" ? 8 : 6);
export const symbolOf = (asset: string) => (asset === "0.0.0" ? "HBAR" : "USDC");

/** `260000` USDC → `0.26`. */
export function units(atomic: string, asset: string): string {
  const d = decimalsOf(asset);
  const s = BigInt(atomic)
    .toString()
    .padStart(d + 1, "0");
  const frac = s.slice(-d).replace(/0+$/, "").padEnd(2, "0");
  return `${s.slice(0, -d)}.${frac}`;
}

/** `0.10` USDC → `100000`, or null when it is not an amount in that asset's precision. */
export function toAtomic(value: string, asset: string): string | null {
  const d = decimalsOf(asset);
  const m = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m || (m[2]?.length ?? 0) > d) return null;
  return BigInt(`${m[1]}${(m[2] ?? "").padEnd(d, "0")}`).toString();
}

/** A Hedera transaction on HashScan, from either id form (`0.0.1@1.2` or `0.0.1-1-2`). */
export const txLink = (txId: string) =>
  `https://hashscan.io/${LEDGER}/transaction/${txId.replace("@", "-").replace(/\.(\d+)$/, "-$1")}`;
