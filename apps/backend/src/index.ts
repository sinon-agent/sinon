import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { config } from "./config.ts";

const app = createApp({ network: config.hederaNetwork, ledgerTopicId: config.ledgerTopicId });

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`sinon backend on :${info.port} (${config.hederaNetwork})`);
});
