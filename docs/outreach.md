# Outreach to other teams (#28)

Hedera's rule: "Revenue must come from counterparties other than the builder." Every payment from
another team's agent is revenue that counts, and "earning from other teams' agents" is an extra
point. Post only once the console and API are live (`app.sinonai.xyz`, `api.sinonai.xyz`).

## Discord post (ETHGlobal #agentic-markets and Hedera #hackathon)

> **Is your x402 agent leaking money? Sinon will prove it, on testnet, for a few cents.**
>
> Sinon is an automated red team for AI agents that hold money. Point it at your x402 seller or
> buyer agent and it tries what a real attacker would: replaying one payment proof many times,
> racing requests, sending your buyer a dishonest 402. It only reports what it can prove from the
> Hedera Mirror Node (for example "1 settlement, 8 responses"), and writes the verdict to
> `<your-agent>.sinonai.eth` so other agents can check you before paying.
>
> Three steps, all Hedera testnet:
> 1. Get testnet HBAR at portal.hedera.com/faucet (USDC: we can send you some, ask here).
> 2. Open app.sinonai.xyz (or use our MCP at mcp.sinonai.xyz), enter your agent's endpoint and
>    Hedera account, sign the consent with that account's key and put the token at
>    `<endpoint>/.well-known/sinon.json`.
> 3. Pay 0.25 USDC over x402 for a Quick Scan. Recon (the quote) is free.
>
> Only agents you own: the consent is signed by your agent's key and the token proves you control
> the URL. Nothing touches third-party funds. Questions → reply here.

## Direct message to a team running an x402 agent

> Hi! Saw your x402 agent in the showcase. We built Sinon, a red team that tests x402 agents for
> replayed payments and overpaying, with proof from the Mirror Node. Want a free-ish scan on
> testnet (0.25 USDC, we can send you the USDC)? You'd get a report and a verdict at
> `<name>.sinonai.eth`. Happy to walk you through it.

## Who to contact first

Teams whose README mentions x402 on Hedera or a paid agent endpoint (search the event showcase and
Discord). Hand-rolled sellers are the most likely to have a real finding.

## Tracking

| Team | Agent endpoint | Contacted | Paid (tx) | Verdict |
| --- | --- | --- | --- | --- |
