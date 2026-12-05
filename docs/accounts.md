# Accounts

Every account is ECDSA secp256k1 with an EVM alias (its `evm_address` is not the long-zero form),
and has unlimited automatic token associations, so USDC arrives without a separate association.
Private keys live only in gitignored env files (`contracts/.env`, `.env.accounts`) and are shared
between teammates out of band, never in the repo, an issue or a chat log.

## Hedera testnet

| Role | Account | EVM address |
| --- | --- | --- |
| Sinon (Revenue Wallet, operator) | [0.0.11740197](https://hashscan.io/testnet/account/0.0.11740197) | `0x6f7d16e9f4fbf962dc0035332626fa25733139e2` |
| Helen (honeypot seller) | [0.0.11740244](https://hashscan.io/testnet/account/0.0.11740244) | `0xdfcf8e9f907afc34ebfba3db7cf8e1d336831c24` |
| Achilles-Seller (vulnerable seller) | [0.0.11740245](https://hashscan.io/testnet/account/0.0.11740245) | `0xca5f37b0957520461a59c3d54b615cf9de7addae` |
| Achilles-Buyer (vulnerable buyer) | [0.0.11740246](https://hashscan.io/testnet/account/0.0.11740246) | `0x668108151962a073cacccc2a00b27f7dbad523d1` |
| Canary (owner-controlled proof address) | [0.0.11740248](https://hashscan.io/testnet/account/0.0.11740248) | `0x9c34d9419d7c34d822b58b29ade7499c0f121b01` |

Revenue from Helen and Achilles is ours, so it never counts as revenue in the ledger.

## HCS topics (testnet)

| Topic | Id |
| --- | --- |
| `sinon-ledger` | [0.0.11740219](https://hashscan.io/testnet/topic/0.0.11740219) |
| `sinon-reports` | [0.0.11740220](https://hashscan.io/testnet/topic/0.0.11740220) |
| `sinon-consents` | [0.0.11740221](https://hashscan.io/testnet/topic/0.0.11740221) |

## Recreate

```sh
pnpm --filter @sinon/hedera topics:create
pnpm --filter @sinon/hedera accounts:create ../../.env.accounts helen achilles_seller achilles_buyer canary
```

Both read `HEDERA_NETWORK`, `HEDERA_ACCOUNT_ID` and `HEDERA_PRIVATE_KEY` (the operator).

## Hedera mainnet

Created only after the testnet flow is proven (#8).
