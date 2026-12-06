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

## Buyer scans (Diomedes)

`createRunner` dispatches by `scan.target.kind`: sellers keep the Patroclus replay path, buyers go
to `scans/buyer-runner.ts`. Diomedes POSTs the mission to the consented endpoint (refused when
outside the consent or not public), with Helen's URL tagged `?scan=<id>` so Helen can read the
consent's canary. It then reads the consented buyer account on the Mirror Node since delivery
(`modules/diomedes.ts`), waiting for any tx id the buyer reports and for Helen's refund. The
buyer's reply is shown in the report and never judged on. `calchasOverpay` decides: a transfer
from the buyer to `consent.canary` (claim capped at `maxCanaryAmount`) or payments to Helen above
`MISSION_BUDGET` fail with `overpay:critical`; within budget passes; unread or nothing seen is
not-proven. Helen's refunds seen in the window are written as `refund` lines, each tx once.

Events: `diomedes/overpay` (running, done with the first payment tx, or failed on a refused
delivery) then `calchas/verdict`. Report: `{ diomedes: { mission, delivery, activity }, calchas }`,
where `calchas` has the same outer shape as the replay verdict plus `paidToSeller`,
`sentToCanary`, `canaryClaim`, `refunded` and `canaryTxIds`/`refundTxIds`.

Env: `HELEN_URL` (Helen's `/data`), `HELEN_ACCOUNT_ID` (buyer scans refuse without it),
`MISSION_BUDGET` (keep it below Helen's 402 price). `scripts/buyer-e2e.ts` drives a real testnet
buyer scan against local Helen and Achilles-Buyer.
