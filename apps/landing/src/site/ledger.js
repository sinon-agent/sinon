// The ledger box: scans and profit, read live from the backend's summary of the HCS ledger
// (mainnet lane; revenue from our own test wallets is already left out there). Until it answers,
// every figure stays a dash: an unread figure is never a zero. Findings are not money, so they are
// not on the ledger; they stay a dash until the scans summary exists.

const API = process.env.NEXT_PUBLIC_API_URL;

// USDC on every chain the ledger books it on: Hedera (mainnet, testnet) and Base (mainnet, Sepolia).
const USDC = new Set([
  "0.0.456858",
  "0.0.429274",
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  "0x036cbd53842c5426634e7929541ec2318f3dcf7e",
]);

/** Atomic units to a whole-token string with two decimals, in bigint (no floats). */
function units(atomic, decimals) {
  const neg = atomic < 0n;
  const a = neg ? -atomic : atomic;
  const base = 10n ** BigInt(decimals);
  const cents = ((a % base) * 100n) / base;
  return `${neg ? "−" : ""}${(a / base).toLocaleString("en-US")}.${cents.toString().padStart(2, "0")}`;
}

export async function initLedger() {
  const scans = document.querySelector('[data-stat="scans"]');
  const profit = document.querySelector('[data-stat="profit"]');
  if (!API || !scans || !profit) return;
  try {
    const r = await fetch(`${API.replace(/\/$/, "")}/v1/ledger/summary?lane=mainnet`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) return;
    const { lanes } = await r.json();
    if (!Array.isArray(lanes)) return;
    const lane = lanes.find((l) => l.lane === "mainnet");
    // A lane with no lines yet is a real zero: the ledger was read and holds nothing.
    let net = 0n;
    for (const a of lane?.byAsset ?? []) {
      if (!USDC.has(String(a.asset).toLowerCase()) || a.decimals !== 6) continue;
      net += BigInt(a.revenue) - BigInt(a.cost) - BigInt(a.refund);
    }
    scans.textContent = (lane?.scans ?? 0).toLocaleString("en-US");
    profit.textContent = units(net, 6);
  } catch {
    // Unreachable or malformed: the dashes stay.
  }
}
