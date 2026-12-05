# packages/shared

Zod schemas every app shares. Change them here, never redefine a shape locally.

- `ScanEvent`: one SSE line of a live run.
- `LedgerEntry`: one HCS message on `sinon-ledger`.
- `Consent`: the message the target's key signs.
- `AtomicAmount`, `Network`, `Lane`: money is a decimal string in the smallest unit.
- `AI_AGENTS`, `AI_PACKAGES`: the only agents and packages allowed to reach a paid model.
