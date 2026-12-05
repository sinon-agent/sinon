#!/bin/sh
# Verify a deployed implementation. Every deploy is verified before its address is published.
#   script/verify.sh <network> <address> <path:Contract>
# network: hedera_testnet | hedera_mainnet | sepolia | mainnet | base
set -eu
network=$1 address=$2 contract=$3
case "$network" in
  hedera_testnet) chain=296 ;;
  hedera_mainnet) chain=295 ;;
esac
case "$network" in
  hedera_*)
    # HashScan verification runs on Sourcify
    forge verify-contract "$address" "$contract" --chain-id "$chain" \
      --verifier sourcify --verifier-url https://server-verify.hashscan.io/ ;;
  *)
    forge verify-contract "$address" "$contract" --chain "$network" --watch ;;
esac
