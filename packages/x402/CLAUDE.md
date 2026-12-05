# packages/x402

Owner: Axel. x402 v2, `@x402/*` pinned to `~2.33.0` (the packages lock each other's minor).

- **Seller**: Blocky402 for `hedera:testnet` and `hedera:mainnet` (USDC first, HBAR for Quick
  Scan), PayAI for Base (`eip155:8453`). Upfront only: settle succeeds before any job runs.
- **Buyer**: pays agent402 (inference) and targets (test purchases). Reads the price from the 402
  before paying, refuses anything over the scan budget, and keeps `spendControls` as an emergency
  brake plus a `payTo` allowlist.
- Hedera only supports the `exact` scheme, so every quote is a fixed price.
- Every settle in or out produces a `LedgerEntry` (`@sinon/shared`).
