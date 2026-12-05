# apps/status

Owner: Axel. Public status page for `status.sinonai.xyz` (Next.js 16).

- Every check is free: no payment, no paid model call. agent402 is healthy when it answers 402.
- A service whose URL is not configured shows "Not deployed" and a dash, never "Down" or 100%.
- History: `pnpm --filter @sinon/status check` runs every check once and appends one message to
  the `sinon-status` HCS topic; the page reads the last 7 days from the Mirror Node.
