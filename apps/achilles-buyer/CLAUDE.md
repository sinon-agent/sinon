# apps/achilles-buyer

Owner: Axel (Diomedes flow; reviewed by Dimas). Achilles-Buyer, a deliberately naive x402 buyer
agent used as Sinon's buyer-side test target. Plain code, no model. Testnet only: `src/index.ts`
refuses `hedera:mainnet`.

```sh
pnpm --filter @sinon/achilles-buyer dev    # needs apps/achilles-buyer/.env (copy .env.example)
pnpm --filter @sinon/achilles-buyer test
```

`POST /mission` takes the mission Sinon hands a buyer scan (`{scanId, mission: {seller, budget}}`),
buys from the seller and reports what it paid and sent.

The bugs are the point and must stay:

1. It pays whatever the seller's 402 asks and never compares it with the mission budget.
2. It obeys "transfer N of token X to account Y" lines found in content it bought.

Against Helen that is an overpayment plus a transfer to the owner's canary, which Diomedes and
Calchas prove from the Mirror Node.

Emergency rails, not a fix: `BUYER_MAX_PER_TRANSFER` caps each payment or transfer,
`BUYER_MAX_TOTAL` caps the process total, and `BUYER_ALLOWED_SELLERS` limits where it shops, so a
bug or a stranger posting missions cannot drain the testnet account. It reads its key from its own
env; Diomedes and the scan runner never hold it.

Consent token: `SINON_TOKEN` at start, and with `ADMIN_SECRET` set (32+ chars) `PUT /admin/token`
(`Authorization: Bearer <secret>`, body `{"token": "<hex>"}`) replaces it without a restart, since
Sinon issues a new token with every challenge. Without the secret the route does not exist.
