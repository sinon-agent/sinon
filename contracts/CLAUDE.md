# contracts

Owner: Axel. Foundry, Solidity 0.8.30 (`evm_version = cancun`, Hedera's target), OpenZeppelin 5.6.1.

```sh
pnpm contracts:deps          # from the repo root; lib/ is not committed
forge build && forge test && forge fmt --check && forge lint
```

## Contracts

| Contract | Job |
| --- | --- |
| `SinonVerdictRegistry` | Sinon's verdicts on Hedera, written only by Calchas (`VERDICT_WRITER_ROLE`), so Hedera contracts can act on them. `isSafe` is true only for an unexpired pass |
| `SinonGuardedWallet` | A buyer agent's wallet that refuses to pay any target that is not `isSafe`, with a cap per token. Holds HTS tokens after `associate(token)` (HIP-719) |

Deploy: `script/DeployVerdictGate.s.sol` (registry + one wallet behind UUPS proxies).

## Every contract is upgradeable

- Inherit `src/base/SinonUpgradeable.sol` (UUPS + AccessControl). It locks initializers in the
  constructor and gates `upgradeToAndCall` behind `UPGRADER_ROLE`.
- Deploy behind `ERC1967Proxy`; **always talk to the proxy**, never the implementation.
- State lives in an ERC-7201 namespace per contract. New fields are appended to the end of the
  struct, never inserted. No state variables declared outside the namespace.
- No constructors with logic, no `selfdestruct`, no `delegatecall` to arbitrary targets.
- `DEFAULT_ADMIN_ROLE` and `UPGRADER_ROLE` go to the team multisig, never to a server hot key.
- Every upgrade ships a test that upgrades a proxy with live-shaped state and reads it back.

## Every deploy is verified

Verify the implementation before its address goes into the README, `docs/` or any package:

```sh
script/verify.sh 296 <impl> src/Foo.sol:Foo        # Hedera testnet (HashScan reads Sourcify)
script/verify.sh 11155111 <impl> src/Foo.sol:Foo   # Sepolia
```

Hedera: verify on chain 296 (testnet) or 295 (mainnet) and check the green "verified" badge on
HashScan. Deploy scripts take `--verify` where the chain supports it; the PR carries the explorer
links.
