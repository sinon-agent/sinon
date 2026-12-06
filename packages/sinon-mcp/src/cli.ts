#!/usr/bin/env -S node --experimental-strip-types
import { createInterface } from "node:readline";
import { createProxy, type JsonRpcMessage } from "./proxy.ts";

/**
 * `npx sinon-mcp --remote https://mcp.sinonai.xyz` runs a local stdio MCP server that forwards to
 * the Sinon remote endpoint, so any MCP client that speaks stdio can reach the Sinon tools. The
 * agent account, its key and the spend cap come from the environment:
 *
 *   SINON_AGENT_ACCOUNT   the agent's Hedera account id, sent to the remote
 *   SINON_AGENT_KEY       the agent's key, used to sign a payment (auto-payment is not wired yet)
 *   MAX_SPEND             atomic units the agent may spend on one paid call; over it, the proxy
 *                         refuses the payment instead of passing the charge through
 *
 * Messages are newline-delimited JSON-RPC, the MCP stdio framing.
 */

function parseArgs(argv: string[]): { remote: string } {
  let remote = process.env.SINON_MCP_REMOTE ?? "";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--remote" && argv[i + 1]) {
      remote = argv[i + 1] as string;
      i++;
    }
  }
  if (!remote) {
    console.error("sinon-mcp: pass --remote <url> or set SINON_MCP_REMOTE");
    process.exit(2);
  }
  // Accept a bare host and target the single MCP endpoint on it.
  return { remote: remote.endsWith("/mcp") ? remote : `${remote.replace(/\/$/, "")}/mcp` };
}

function main() {
  const { remote } = parseArgs(process.argv.slice(2));
  const maxSpendRaw = process.env.MAX_SPEND;
  const account = process.env.SINON_AGENT_ACCOUNT;

  const proxy = createProxy({
    remoteUrl: remote,
    ...(maxSpendRaw && /^\d+$/.test(maxSpendRaw) ? { maxSpend: BigInt(maxSpendRaw) } : {}),
    ...(account ? { headers: { "x-sinon-agent": account } } : {}),
  });

  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    void (async () => {
      let message: JsonRpcMessage;
      try {
        message = JSON.parse(trimmed) as JsonRpcMessage;
      } catch {
        process.stdout.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })}\n`,
        );
        return;
      }
      try {
        const response = await proxy.handle(message);
        if (response !== null) process.stdout.write(`${JSON.stringify(response)}\n`);
      } catch (err) {
        process.stdout.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: message.id ?? null, error: { code: -32000, message: `proxy error: ${String(err)}` } })}\n`,
        );
      }
    })();
  });
}

main();
