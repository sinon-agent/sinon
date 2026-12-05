# contracts

Owner: Axel. Foundry, Solidity 0.8.30 (`evm_version = cancun`, Hedera's target), OpenZeppelin 5.6.1.

```sh
pnpm contracts:deps          # from the repo root; lib/ is not committed
forge build && forge test && forge fmt --check && forge lint
```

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
script/verify.sh hedera_testnet <impl> src/Foo.sol:Foo   # HashScan, through Sourcify
script/verify.sh sepolia <impl> src/Foo.sol:Foo           # Etherscan
```

Hedera: verify on chain 296 (testnet) or 295 (mainnet) and check the green "verified" badge on
HashScan. Deploy scripts take `--verify` where the chain supports it; the PR carries the explorer
links.
