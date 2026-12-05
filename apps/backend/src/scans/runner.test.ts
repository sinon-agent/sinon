import assert from "node:assert/strict";
import { test } from "node:test";
import type { RunContext } from "./routes.ts";
import { createRunner } from "./runner.ts";
import type { Scan } from "./store.ts";

const ctx: RunContext = { emit: async () => {} };
const scan = { id: "sc_test", target: { endpoint: "http://target.test/api" } } as unknown as Scan;

test("a runner without the test buyer keys refuses a paid scan instead of faking a verdict", async () => {
  const runner = createRunner({
    network: "hedera:testnet",
    assets: ["0.0.0"],
    maxPerPayment: "100000000",
  });
  await assert.rejects(
    runner(scan, ctx),
    /PATROCLUS_ACCOUNT_ID and PATROCLUS_PRIVATE_KEY are not set/,
  );
});
