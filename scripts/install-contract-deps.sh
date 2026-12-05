#!/bin/sh
# contracts/lib is not committed; this restores it at pinned versions.
set -eu
cd "$(dirname "$0")/../contracts"
forge install foundry-rs/forge-std --no-git
forge install OpenZeppelin/openzeppelin-contracts@v5.6.1 --no-git
forge install OpenZeppelin/openzeppelin-contracts-upgradeable@v5.6.1 --no-git
