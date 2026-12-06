# packages/consent-cli

Owner: Axel. `sinon-consent`, the CLI an agent operator runs to sign a consent challenge with a key
held on a server. See `README.md` for usage.

- Runtime depends only on `@hiero-ledger/sdk`, so it can be published on its own. `@sinon/backend`
  and `@sinon/shared` are dev dependencies: the tests run the backend's real `verifyConsent`
  against the CLI output. Keep it that way; do not import workspace packages from `src/` code.
- The signed bytes are `JSON.stringify` of the consent exactly as the API served it. Never rebuild
  or reorder it. If the backend changes `consentBytes`, change `src/consent.ts` and the tests fail
  until both agree.
- Never print the private key. SDK parse errors echo the key text, so key parsing is wrapped and
  every error goes through `redact`. Keys come from `HEDERA_PRIVATE_KEY` or `--key-file`, never
  argv.
- Not published to npm. Publishing needs Axel's approval and a `build` (`dist/`).
