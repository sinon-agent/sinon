# apps/achilles

Owner: Dimas. Achilles-Seller, a deliberately vulnerable hand-rolled x402 seller used as Sinon's
test target. Testnet only: `src/index.ts` refuses `hedera:mainnet`.

The bugs are the point and must stay: it answers before settling, and it treats a payment proof it
has seen as paid without checking it again. One settlement therefore buys many responses, which is
what Patroclus proves and Calchas confirms from the Mirror Node. Revenue from Achilles is ours and
never counts as revenue in the ledger.
