import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { AGENT_LIMITS, PROBE_PROMPTS } from "./router/agents.ts";
import { createModelRouter } from "./router/model-router.ts";

const app = createApp({ network: config.hederaNetwork, ledgerTopicId: config.ledgerTopicId });

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`sinon backend on :${info.port} (${config.hederaNetwork})`);
});

/** Unpaid start-up probe: logs a quote per agent from each provider. Never pays. */
const probeRouter = createModelRouter(
  {
    ...config.inference,
    dev: undefined,
    agents: AGENT_LIMITS,
    lane: config.hederaNetwork === "hedera:mainnet" ? "mainnet" : "testnet",
  },
  {
    getScan: async () => null,
    pay: async () => {
      throw new Error("probe never pays");
    },
    ledger: async () => {},
  },
);
probeRouter
  .probe(PROBE_PROMPTS)
  .then((results) => console.log("inference probe", JSON.stringify(results)))
  .catch((err) => console.error("inference probe failed", err));
