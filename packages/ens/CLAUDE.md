# packages/ens

Owner: Axel. ENSv2 on Sepolia (verdicts) and mainnet (`usesinon.eth`). viem 2.58+ to read, ENSjs
5.4 to write (ens-cli has no data records or role grants).

- Two PermissionedResolvers: A (team only) holds `usesinon.eth`; B holds the fleet and every
  verdict subname. Calchas's key gets setter roles for `sinon:*` keys on B only, because a per-key
  grant applies to every name in a resolver.
- Read through the Universal Resolver. Do not gate on `supportsInterface(0xecbfada3)`: it returns
  false while `data()` still works.
- No hardcoded values anywhere a judge can see: every verdict and record is read live.
