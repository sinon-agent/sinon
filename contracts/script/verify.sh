#!/bin/sh
# Verify a deployed contract on Sourcify. Every deploy is verified before its address is published.
# HashScan reads Sourcify (its old verify server now redirects to sourcify.dev), and Sourcify
# supports Hedera (295 mainnet, 296 testnet) as well as Sepolia, mainnet and Base.
#   script/verify.sh <chain-id> <address> <path:Contract> [abi-encoded constructor args]
# For an ERC1967Proxy, pass the encoded (implementation, initData) as the fourth argument.
set -eu
chain=$1 address=$2 contract=$3 args=${4:-}
if [ -n "$args" ]; then
  forge verify-contract "$address" "$contract" --chain "$chain" --verifier sourcify --constructor-args "$args" --watch
else
  forge verify-contract "$address" "$contract" --chain "$chain" --verifier sourcify --watch
fi
curl -s "https://sourcify.dev/server/v2/contract/$chain/$address" | grep -o '"match":"[a-z_]*"'
