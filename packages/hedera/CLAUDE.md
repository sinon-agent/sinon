# packages/hedera

Owner: Axel. `@hiero-ledger/sdk` (not `@hashgraph/sdk`), Mirror Node REST.

- Sinon's account is ECDSA **with an EVM alias**; its `evm_address` on Mirror Node must not be the
  long-zero form. The same key is the Base and Arbitrum address.
- Every receiving account associates USDC first (`0.0.429274` testnet, `0.0.456858` mainnet), and
  USDT0 (`0.0.10282787`) on mainnet for the rebalance.
- HCS topics: `sinon-ledger`, `sinon-reports`, `sinon-consents`, separate for testnet and mainnet.
- Rebalance (USDC to USDT0 on SaucerSwap, OFT to Arbitrum, Across to Base USDC) is a resumable
  state machine: LOCK, QUOTE, SWAP, SEND, WAIT, ACROSS, DONE. One at a time, never sent twice.
