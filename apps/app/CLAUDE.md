# apps/app

Owner: Izhar. Next.js 16 (App Router), Tailwind 4. Read `AGENTS.md` first: this Next.js version
differs from older docs.

Dark, data-dense security console with a live network graph (Sinon, its agents, the target and the
chains as nodes; attacks and money as edges) driven by the SSE stream (`ScanEvent` in
`@sinon/shared`).

Pages: new scan (connect wallet, target, recon + quote, consent, pay), live run, report (with
Rescan), verdict (`<name>.sinonai.eth` resolved live, no hardcoded values), fleet, treasury (from
the HCS ledger).

Layout changes animate smoothly and respect `prefers-reduced-motion`.

## Layout

- Served under `basePath: "/app"` (`sinonai.xyz/app`); the landing owns the domain root. Plain
  `<a>` and `<img>` paths need the `/app` prefix; `Link`, `redirect` and the router add it.
- `src/lib/ens.ts`: every ENS read (viem, Sepolia, through the Universal Resolver in `@sinon/ens`).
  Public RPCs that allow browser CORS are tried in order; `NEXT_PUBLIC_SEPOLIA_RPC_URL` goes first.
- `src/lib/sinon-ens.ts`: the browser-safe modules of `@sinon/ens`, imported one by one. The
  package index also exports the verdict publisher, which pulls in Node-only Hedera code.
- `src/app/verdict/`: the verdict page, for someone about to pay an agent. `?name=<label>` makes a
  verdict link shareable. It shows the check and its answer only.
- `src/app/fleet/` ("About Sinon"), in the landing page's HUD voice: a count strip, the line-up
  map (`army.ts`, same layout as the landing's army panel) with a dossier on the picked soldier,
  the scan steps, and `sinonai.eth` as a terminal reads it. ENS descriptions and records are read
  live; only the four internal soldiers (no ENS name) carry fixed roles. Kept off the verdict page
  so readers never mistake Sinon's agents for what they check.
- Both pages are one centred column (880px).
- `src/components/header.tsx`: the landing page's header, ported (prompt, `// LINKS` with a pip),
  fixed across the top: no capsule on scroll and no button on the right, by the owner's choice.
  Pages scroll inside `.scroller` under it, so the scrollbar starts below the header.

## Verdict page rules

- A failed read is "Unread" with a retry, never "No verdict": an unread verdict is not an absent one.
- Records that are present but incomplete show as "Incomplete", never as pass.
- A verdict past `sinon:expires` shows as expired, whatever `sinon:status` says (`effectiveStatus`).
- The fleet list comes from `FLEET` in `@sinon/ens`; descriptions and kinds are read live. Agents
  with kind `target` are the demo targets; the rest are Sinon's own.
