# sinon-mcp

A local stdio proxy that forwards a plain MCP client to the Sinon remote MCP endpoint, so an agent
can reach the Sinon tools (`sinon_quote`, `sinon_scan`, `sinon_status`, `sinon_report`,
`sinon_verdict`) through any MCP client that speaks stdio.

```bash
npx sinon-mcp --remote https://mcp.sinonai.xyz
```

Environment:

| Variable | Meaning |
| --- | --- |
| `SINON_MCP_REMOTE` | Remote endpoint, if `--remote` is not passed. |
| `SINON_AGENT_ACCOUNT` | The agent's Hedera account id, sent to the remote. |
| `SINON_AGENT_KEY` | The agent's key, used to sign a payment for `sinon_scan`. |
| `MAX_SPEND` | Most the agent may spend on one paid call, atomic units. Over it, the proxy refuses. |

The proxy relays every JSON-RPC message to the remote and enforces the `MAX_SPEND` cap on a paid
tool before the charge reaches the client. Auto-signing a payment from the agent key is not wired
yet; the proxy forwards the payment challenge to the client and refuses it when it is over the cap.
Completing the auto-payment leg reuses the x402 buyer in `@sinon/x402`.

Runs on Node 22+ (`--experimental-strip-types`).
