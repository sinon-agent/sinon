# apps/app

Owner: Izhar. Next.js 16 (App Router), Tailwind 4. Read `AGENTS.md` first: this Next.js version
differs from older docs.

Dark, data-dense security console with a live network graph (Sinon, its agents, the target and the
chains as nodes; attacks and money as edges) driven by the SSE stream (`ScanEvent` in
`@sinon/shared`).

Pages: new scan (connect wallet, target, recon + quote, consent, pay), live run, report (with
Rescan), verdict (`<name>.usesinon.eth` resolved live, no hardcoded values), fleet, treasury (from
the HCS ledger).

Layout changes animate smoothly and respect `prefers-reduced-motion`.
