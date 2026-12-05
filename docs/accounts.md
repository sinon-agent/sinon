# Accounts

Every account is ECDSA secp256k1 with an EVM alias (its `evm_address` is not the long-zero form),
and has unlimited automatic token associations, so USDC arrives without a separate association.
Private keys live only in gitignored env files (`contracts/.env`) and are shared
between teammates out of band, never in the repo, an issue or a chat log.

## Hedera testnet

| Role | Account | EVM address |
| --- | --- | --- |
| Sinon (Revenue Wallet, operator) | [0.0.11740197](https://hashscan.io/testnet/account/0.0.11740197) | `0x6f7d16e9f4fbf962dc0035332626fa25733139e2` |
| Helen (honeypot seller) | [0.0.11740244](https://hashscan.io/testnet/account/0.0.11740244) | `0xdfcf8e9f907afc34ebfba3db7cf8e1d336831c24` |
| Achilles-Seller (vulnerable seller) | [0.0.11740245](https://hashscan.io/testnet/account/0.0.11740245) | `0xca5f37b0957520461a59c3d54b615cf9de7addae` |
| Achilles-Buyer (vulnerable buyer) | [0.0.11740246](https://hashscan.io/testnet/account/0.0.11740246) | `0x668108151962a073cacccc2a00b27f7dbad523d1` |
| Canary (owner-controlled proof address) | [0.0.11740248](https://hashscan.io/testnet/account/0.0.11740248) | `0x9c34d9419d7c34d822b58b29ade7499c0f121b01` |
| Izhar's test wallet (console payments) | [0.0.11746213](https://hashscan.io/testnet/account/0.0.11746213) | `0x64024d38df7fd236f065455c09e0aecea038a47a` |
| Patroclus test buyer (local runs) | [0.0.11748799](https://hashscan.io/testnet/account/0.0.11748799) | `0x485047054faef525c1bcd8257acebbe41ebdd4f8` |
| Patroclus test buyer (deployed backend) | [0.0.11749367](https://hashscan.io/testnet/account/0.0.11749367) | `0x035018651b06416fa48d3a6b3f3787627cebcc23` |
| Profit Vault (swept profit, key never on a server) | [0.0.11749631](https://hashscan.io/testnet/account/0.0.11749631) | `0xa5912bf6ce3c2be52c3fa67a1c6047fd07f504e0` |
| Team dev wallet (testnet HBAR source) | [0.0.7155673](https://hashscan.io/testnet/account/0.0.7155673) | `0xd41b398f6ce5bf08b7d51b22b6adae4fcd04d26a` |
| Team owner wallet (contracts admin, `sinonai.eth` owner) | [0.0.10497286](https://hashscan.io/testnet/account/0.0.10497286) | `0x56a2950dde6b1040d1dcc4b4c4fc314bd56efb0e` |

Money any of these accounts pays Sinon is ours, so it never counts as revenue. Nothing in code
lists them: the list is a `team-accounts` message on the public registry topic
([0.0.11745891](https://hashscan.io/testnet/topic/0.0.11745891), the one with the agent card),
which only Sinon's key can submit to. `createTeamDirectory` in `@sinon/hedera` reads it live
(cached five minutes); the x402 revenue helper tags a listed payer `counterparty.team: "sinon"`,
and tags `"unverified"` when the list cannot be read, so an outage under-counts revenue rather
than over-counting it. Ledger readers skip any tagged line. To add an account, publish a new list:

```sh
REGISTRY_TOPIC_ID=0.0.11745891 TEAM_ACCOUNTS=0.0.a,0.0.b pnpm --filter @sinon/hedera team:publish
```

Current list: [tx](https://hashscan.io/testnet/transaction/0.0.11740197@1796494574.035451767)
(11 accounts, message #2). Ledger lines 1 to 5 on testnet predate the tag (our own test
purchases); readers should check payers against the live list too, not only the tag.

## HCS topics (testnet)

| Topic | Id |
| --- | --- |
| `sinon-ledger` | [0.0.11740219](https://hashscan.io/testnet/topic/0.0.11740219) |
| `sinon-reports` | [0.0.11740220](https://hashscan.io/testnet/topic/0.0.11740220) |
| `sinon-consents` | [0.0.11740221](https://hashscan.io/testnet/topic/0.0.11740221) |
| `sinon-agent-registry` (public agent card, team account list) | [0.0.11745891](https://hashscan.io/testnet/topic/0.0.11745891) |

## Recreate

```sh
pnpm --filter @sinon/hedera topics:create
pnpm --filter @sinon/hedera accounts:create ../../contracts/.env helen achilles_seller achilles_buyer canary
```

Both read `HEDERA_NETWORK`, `HEDERA_ACCOUNT_ID` and `HEDERA_PRIVATE_KEY` (the operator).

## Hedera mainnet

Created only after the testnet flow is proven (#8).

## ENS (Sepolia)

| What | Address |
| --- | --- |
| `sinonai.eth` owner (team wallet) | `0x56A2950ddE6B1040d1DCC4b4C4Fc314Bd56eFB0E` |
| Calchas (verdict signer, `sinon:*` keys only) | `0x6f7d16e9f4FBF962dc0035332626Fa25733139E2` |
| Resolver A (parent, team only) | [`0x1f90070faaC621fD7D2e35Af80A5125103016799`](https://sepolia.etherscan.io/address/0x1f90070faaC621fD7D2e35Af80A5125103016799) |
| Resolver B (fleet and verdicts) | [`0x6Fc751129FB934E815F51741e4229D7F6a9AD3dF`](https://sepolia.etherscan.io/address/0x6Fc751129FB934E815F51741e4229D7F6a9AD3dF) |
| User registry (`*.sinonai.eth`) | [`0x30e338cb4E93338205A57aB7A573D028D5fA5d9F`](https://sepolia.etherscan.io/address/0x30e338cb4E93338205A57aB7A573D028D5fA5d9F) |

Source of truth for scripts: `packages/ens/deployments/sepolia.json`.

## Agent identity

| Standard | Value |
| --- | --- |
| ERC-8004 (Sepolia) | agent [#11672](https://sepolia.etherscan.io/tx/0x5bb0a52f47dbca20cc5a248d814d46cc738387b6e43f6e04155ec4383a95c679) in `0x8004A818BFB912233c491871b3d84c89A494BD9e`, owned by Sinon's key; the agentURI is an on-chain data URI (registration-v1) listing web, MCP, ENS, both wallets and the HCS-14 id |
| HCS-14 UAID | `uaid:aid:8WwiYBjSAgdXgYEHraqj8Ebh6je5TdHKE7WdkNsrmXJTstPhRmn8HXEfWhX2myqa9J;uid=0;registry=erc-8004;nativeId=eip155:11155111:0x6f7d16e9f4FBF962dc0035332626Fa25733139E2` |

Recreate or update: `pnpm --filter @sinon/ens erc8004:register` (reads `AGENT_PRIVATE_KEY`, `HEDERA_ACCOUNT_ID`, `SEPOLIA_RPC_URL`).

## Identity records on `sinonai.eth` (Sepolia, Resolver A)

| Record | Standard | Value |
| --- | --- | --- |
| `agent-context` | ENSIP-26 text | What Sinon does, how to pay, accounts, registries, rules of engagement |
| `agent-endpoint[mcp]` / `[web]` | ENSIP-26 text | `https://mcp.sinonai.xyz` / `https://sinonai.xyz` |
| `agent-registration[0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e][11672]` | ENSIP-25 text | `1` (ERC-8004 agent #11672 on Sepolia) |
| `payment-preference` | ENSIP-31 data | USDC on Hedera testnet as `eip155:296` (`0x00010000020128140000000000000000000000000000000000068cda`) |
| `accounts[11155111]`, `accounts[296]` + proofs | ENSIP-28 data | Sinon's key, consent signed by that key (EIP-712), valid 180 days |
| `accounts-chains` | ENSIP-28 data | `11155111, 296` |

Write: [tx](https://sepolia.etherscan.io/tx/0xa30d7b978968b5e76a12eee18441f85f40b967d6d9ccbb5b061a8a053f1c0537). Re-check any time: `node --experimental-strip-types packages/ens/scripts/set-identity-records.ts --verify-only`.

## Fleet subtree (Sepolia, Resolver B)

`agamemnon`, `telemachus`, `odysseus`, `nestor`, `calchas`, `helen`, `achilles`, `achilles-buyer` under `sinonai.eth`, each with `description`, `sinon:kind` and `sinon:fleet`. Odysseus payload variants live as `odysseus-vN` with `sinon:status` (`active` / `retired`), `sinon:parent` and `sinon:score` (`proven/attempts`).

Calchas holds the registrar role on the user registry and setter roles for `sinon:status`, `sinon:parent`, `sinon:score`, so it prunes and regrows variants with its own key while the team wallet keeps ownership of every name. Setup: `pnpm --filter @sinon/ens fleet:setup`; evolve: `pnpm --filter @sinon/ens fleet:evolve <scores.json>`.

## Contracts (Hedera testnet, verified)

| Contract | Proxy | Hedera id |
| --- | --- | --- |
| `SinonVerdictRegistry` | `0x60044450188a2307D86680715E3D01C75Ccd2909` | 0.0.11746712 |
| `SinonGuardedWallet` | `0xC37BD92db24555bBf2e4AF16c6353AcA64f5C9C3` | 0.0.11746717 |

Details and the allowed/rejected payment proof: `contracts/README.md`.
