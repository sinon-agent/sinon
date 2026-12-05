# apps/backend

Owner: Dimas. Hono on Node 22. One process serves `api.sinonai.xyz` and `mcp.sinonai.xyz`.

```sh
pnpm --filter @sinon/backend dev    # needs apps/backend/.env (copy .env.example)
pnpm --filter @sinon/backend test
```

## Responsibilities

| Component | Job |
| --- | --- |
| Ajax | consent challenge, signature check against the target's key on Mirror Node, `.well-known/sinon.json` token, scope, rate limit, payment intake |
| Scans | `POST /v1/quote` (recon, free), `POST /v1/scans` (402, settle, then run), `GET /v1/scans/:id`, SSE `/v1/scans/:id/events`, rescan |
| Verdict | `GET /v1/verdict/:name`: ENS verdict (Sepolia) + live Hedera gate status from `SinonVerdictRegistry`. Honest status when the registry is unreachable or undeployed, never a fabricated pass |
| Demo | `POST /v1/demo/guarded-pay` (testnet only, rate limited): a buyer pays through `SinonGuardedWallet` with the Achilles-Buyer key held on the server; shows a blocked unverified target against an allowed verified one |
| MCP | `sinon_quote`, `sinon_scan` (paid, `@x402/mcp`), `sinon_status`, `sinon_report`, `sinon_verdict` |
| Patroclus, Diomedes | replay/race and overpayment probes (code) |
| Calchas | verdict from Mirror Node; signs ENS verdict writes |
| Palamedes | price, budget, dynamic `accepts`, ledger, rebalance trigger, modes |
| Model router | the only code that pays agent402; quote before pay; refuses free paths |

Events follow `ScanEvent`, ledger lines follow `LedgerEntry` (`@sinon/shared`).
