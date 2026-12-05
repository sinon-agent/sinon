# Sinon contracts

Upgradeable (UUPS) Solidity contracts, built with Foundry and OpenZeppelin 5.6.1.

```sh
pnpm contracts:deps
forge build
forge test
```

Deployments (proxy and implementation, each with its verified explorer link) are listed here as
they happen.

| Contract | Network | Proxy | Implementation |
| --- | --- | --- | --- |
| `SinonVerdictRegistry` | Hedera testnet | [`0x6004…2909`](https://hashscan.io/testnet/contract/0x60044450188a2307D86680715E3D01C75Ccd2909) (0.0.11746712) | [`0x6131…4111`](https://hashscan.io/testnet/contract/0x6131aFD6bB5782719AF0fa1b539A57De436a4111) |
| `SinonGuardedWallet` | Hedera testnet | [`0xC37B…C9C3`](https://hashscan.io/testnet/contract/0xC37BD92db24555bBf2e4AF16c6353AcA64f5C9C3) (0.0.11746717) | [`0x36A6…64B1`](https://hashscan.io/testnet/contract/0x36A6864248C59E6e23A5215e555892209Adf64B1) |

All four are verified on Sourcify (`exact_match`, creation and runtime), which HashScan reads.
Roles: admin and upgrader `0x56A2…FB0E` (team), verdict writer `0x6f7d…39E2` (Calchas), spender
`0x6681…23d1` (Achilles-Buyer, the demo buyer agent).

### Testnet proof

| Step | Tx | Result |
| --- | --- | --- |
| Wallet associates USDC (HIP-719) | [tx](https://hashscan.io/testnet/transaction/0x6e8fe1a48f803d772c1abf497ec79baf308d97998615c5a9b61fb712c1a24617) | success |
| Calchas records Achilles-Seller as `fail` (`replay:critical`, report hash from the real replay scan) | [tx](https://hashscan.io/testnet/transaction/0xfdf43acd52a871e3118ade51a237abb3afd56ea0eb3e2edd83abbdf0d0bb4103) | success |
| Agent tries to pay Achilles-Seller | [tx](https://hashscan.io/testnet/transaction/0x48beff16021012c2626f573c444f2fbb20fecf6d0090504e9fdf8e3ef800dfe7) | **reverted** `TargetNotVerified(0xca5f…addae)`, nothing moved |
| Calchas records a default-middleware seller as `pass` (scan: 1 response, 1 settlement, [settlement](https://hashscan.io/testnet/transaction/0.0.7162784-1796480184-560330228)) | [tx](https://hashscan.io/testnet/transaction/0x72ccb7816e3c01e0f0e8dfba70c74174b3999bd0d3f733a86f50edd464f0fc9d) | success |
| Agent pays the verified seller 0.01 USDC | [tx](https://hashscan.io/testnet/transaction/0x0645ce72be8725ab89b171b331103d276258618c8e422005bded1a3adde9f164) | success |
| Agent tries 1.000001 USDC (cap 1 USDC) | [tx](https://hashscan.io/testnet/transaction/0x792853cc5dfb75b27c029d9d6bf9244502acca4e71ac951cf1db558c23ea1c24) | **reverted** `OverCap` |
