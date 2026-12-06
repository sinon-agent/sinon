# apps/app

Owner: Izhar. Next.js 16 (App Router), Tailwind 4. Read `AGENTS.md` first: this Next.js version
differs from older docs.

Dark, data-dense security console with a live network graph (Sinon, its agents, the target and the
chains as nodes; attacks and money as edges) driven by the SSE stream (`ScanEvent` in
`@sinon/shared`).

Pages: dashboard (your agents and scans), scan (connect wallet, target, recon + quote, consent, pay, then the live run and report
with Rescan, all on one page), verdict (`<name>.sinonai.eth` resolved live, no hardcoded values), fleet, treasury (from
the HCS ledger).

Layout changes animate smoothly and respect `prefers-reduced-motion`.

## Layout

- Served at `app.sinonai.xyz`, its own subdomain, from the root path (no `basePath`). The
  landing at `sinonai.xyz` opens it in a new tab.
- `src/lib/ens.ts`: every ENS read (viem, Sepolia, through the Universal Resolver in `@sinon/ens`).
  Public RPCs that allow browser CORS are tried in order; `NEXT_PUBLIC_SEPOLIA_RPC_URL` goes first.
- Import `@sinon/ens` only (the browser entry). Never `@sinon/ens/node`: it pulls in Node-only
  Hedera code that breaks the dev server and bloats the bundle.
- `src/app/scan/`: the page the console opens on. A strip of five stages, one on show at a time
  across the full width: connect the wallet, recon and quote (free), consent (the
  `.well-known/sinon.json` token, then the consent signed by the account key), pay, and the live
  run. Each step waits for the one before; changing anything upstream clears what was signed. Paying
  puts `?id=<scanId>` in the URL, which opens the live run in place; a finished stage can be opened
  again from the strip. No side-by-side columns here: the owner chose one stage at a time so no
  panel runs on longer than its neighbour.
- `src/lib/wallet.ts`: HashPack over WalletConnect (`@hashgraph/hedera-wallet-connect`, imported
  from its `dist/lib/dapp` and `dist/lib/shared` so the Reown AppKit adapter stays out), loaded only
  on the scan page. It signs the consent message and the x402 payment: a USDC transfer frozen for
  one node with the facilitator as fee payer, capped at the price shown.
- `src/lib/payee.ts`: before the wallet builds or signs a payment, the 402's `payTo` must resolve
  (Mirror Node, alias else long-zero) to an address in `sinonai.eth`'s `accounts[<chainId>]`
  (ENSIP-28). Unread record or unknown recipient: refuse, never pay.
- `src/lib/api.ts`: the backend's quote, consent and scan routes (`NEXT_PUBLIC_API_URL`). The 402
  is read from its body, since the browser cannot read the `PAYMENT-REQUIRED` header cross-origin.
- `src/app/run/`: the live run (`RunPane`), shown as stage 05 of the scan page; `/run?id=` only
  forwards to `/scan?id=`. The radar graph (the About page's line-up) beside the figures (verdict,
  answers to one payment with one mark per answer, paid, time), two by two at its height; then the
  report, the timeline and the scan record behind tabs, so no panel is stretched to match a longer
  neighbour (the owner's choice). A replay finding's fix is two steps tied to the scan's own
  evidence, with the free rescan at its end. `GET /v1/scans/:id` for the record, then the SSE stream until the scan ends; the stream replays
  past events, so they are kept once each. The graph and timeline come only from events. The report
  reads the replay runner's shape (`src/lib/report.ts`) and shows anything else as unread. Rescan is
  the free one; a paid rescan is not built yet. Its once-in-30-days budget is held on the first scan
  of a rescan chain (walked by `parentId`, as the backend does), so a rescan result offers no free
  rescan of its own; an unread link in the chain offers none. A Deep Scan adds an "AI review"
  under the report (`readAiReport`): Nestor's summary, findings and recommendations, the Odysseus
  run or why it was skipped, and the Markdown copy. Severity follows Calchas: when its verdict is
  fail, the report's severity and every finding Nestor marks proven take the level in
  `calchas.finding`, labelled "Severity: Calchas"; anything else keeps Nestor's level, labelled
  "AI estimate".
- `src/app/dashboard/`: the owner's agents and scans, from two sources joined by scan id:
  `GET /v1/scans?account=` (what the backend holds for the wallet: scans it paid for or that ran
  against it, free rescans included; a consent still awaiting its signature is left out) and the
  ledger topic (revenue lines carry `counterparty.account` and `scanId`). Each scan is then read with
  `GET /v1/scans/:id`. A scan the backend no longer holds keeps its ledger facts and a dash for the
  rest; a paid scan with no ledger line takes its amount from the backend's payment. Spent counts
  only payments from this wallet. If one source cannot be read, the other fills the page and the
  head says which is missing.
- `src/app/treasury/` and `src/lib/ledger.ts`: the books, summed in the browser from the
  `sinon-ledger` HCS topic on the public Mirror Node (no backend needed), so anyone can check each
  line. Testnet and mainnet lanes are separate; a lane without a topic says so. A revenue line from
  a team account is listed but never counted: tagged `counterparty.team`, or in the latest
  `team-accounts` message on the registry topic (read live, nothing hardcoded). If that list cannot
  be read, no revenue is counted. With no cost line on the ledger, cost and profit are a dash, not revenue. Wallet
  balances are read live: Hedera accounts from the Mirror Node, the EVM wallets (`lib/evm-wallets.ts`,
  inference on Base, bridge gas on Arbitrum) from their chain. A zero that was read is a zero, with
  why it is empty; only a failed read is a dash.
- `src/lib/money.ts`: atomic amounts, units and HashScan transaction links, shared by the pages.
- `src/app/verdict/`: the verdict page, for someone about to pay an agent. `?name=<label>` makes a
  verdict link shareable. The resolver's field starts empty with a terminal block cursor and is
  emptied after each check (the name checked heads the answer). The answer is one panel: the ENS
  verdict and the Hedera gate side by side, the three attacks (replay, overpay, injection) always
  listed with what the findings record says for each ("Not tested" when it is not in it), then the
  proof and every record folded. "Try the gate" sits under its own heading below: it is a separate
  demo with two fixed sellers, never the name checked.
- `src/lib/gate.ts`: the Verdict Gate on Hedera (`SinonVerdictRegistry`, `@sinon/ens` helpers). The
  account in `sinon:target` becomes its paying EVM address, and the registry is read live. A target
  that is not a Hedera account has no gate entry and shows a dash, never "safe".
- `src/app/verdict/gate-demo.tsx`: "Try the gate", testnet only. Two buttons call
  `POST /v1/demo/guarded-pay` (the backend holds the buyer key): Achilles-Seller should come back
  blocked with its revert name and no tx, the verified seller paid with its tx. The page shows only
  what the backend answered; amounts are not shown because the response does not carry them.
- `src/app/fleet/` ("About Sinon"): on the left `sinonai.eth`'s records under the line-up map
  (`graph.tsx`, `army.ts`, same layout as the landing's army panel); on the right every soldier as
  one row, grouped by kind (lead, model, code, targets), with its ENS name, its live description and
  the scan steps it takes; a target row links to its verdict. Picking a node on the map marks its
  row. ENS descriptions and records are read live; only the internal soldiers (no ENS name) carry
  fixed roles. Kept off the verdict page so readers never mistake Sinon's agents for what they
  check.
- `src/components/welcome.tsx`: on the first visit, whatever page it opens on, a short tour in a
  `<dialog>` drawn as a terminal window: four steps (what Sinon is, scan your agent, check one
  before paying, every figure read from the chain), a picture on the left and the words on the
  right (stacked on a phone), dots, Skip/Back/Next and Get started. Esc, Close, a backdrop click or
  finishing sets `sinon:welcomed` in `localStorage`, so it does not come back in that browser.
- `src/app/not-found.tsx`, `error.tsx`, `global-error.tsx` with `src/components/oops.tsx`: dead ends
  drawn as a terminal answer (the failed command, the code in large type, what happened, links to
  Scan, Verdict and Dashboard). A 404 and a broken page keep the frame; a page error offers Try
  again. `global-error.tsx` replaces the whole document, so it imports the styles itself.
- Every page uses the full width beside the sidebar, so their edges line up.
- `src/components/sidebar.tsx`: the frame. A bar across the top with the prompt and what the
  console talks to (network, backend `/health` every 30 s, the wallet from `lib/session.ts`), and a
  sidebar with the pages as `// LINKS` and a red bar beside the current one. Pages scroll as one
  inside `.scroller` (no column scrolls on its own, by the owner's choice); under 860px the links
  become a row under the bar.

## Verdict page rules

- A failed read is "Unread" with a retry, never "No verdict": an unread verdict is not an absent one.
- Records that are present but incomplete show as "Incomplete", never as pass.
- A verdict past `sinon:expires` shows as expired, whatever `sinon:status` says (`effectiveStatus`).
- The fleet list comes from `FLEET` in `@sinon/ens`; descriptions and kinds are read live. Agents
  with kind `target` are the demo targets; the rest are Sinon's own.
