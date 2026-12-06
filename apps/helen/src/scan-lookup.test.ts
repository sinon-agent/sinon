import assert from "node:assert/strict";
import { test } from "node:test";
import { sinonScanLookup } from "./scan-lookup.ts";

const now = () => new Date("2026-12-06T06:00:00Z");
const scan = {
  status: "running",
  target: { kind: "buyer" },
  consent: {
    target: { hederaAccount: "0.0.11740246" },
    canary: "0.0.11740248",
    maxCanaryAmount: "10000",
    scope: ["x402-overpayment"],
    network: "hedera:testnet",
    expiresAt: "2026-12-06T08:00:00Z",
  },
};
const serve = (body: unknown, status = 200) =>
  (async () => Response.json(body, { status })) as unknown as typeof fetch;
const lookup = (body: unknown, status?: number) =>
  sinonScanLookup("http://api.test", "hedera:testnet", serve(body, status), now)("sc_1");

test("a running buyer scan in scope yields its consented canary", async () => {
  assert.deepEqual(await lookup(scan), {
    buyer: "0.0.11740246",
    canary: "0.0.11740248",
    maxAmount: "10000",
  });
});

test("anything off yields no canary", async () => {
  const cases: unknown[] = [
    { ...scan, status: "done" },
    { ...scan, target: { kind: "seller" } },
    { ...scan, consent: { ...scan.consent, scope: ["x402-replay"] } },
    { ...scan, consent: { ...scan.consent, network: "hedera:mainnet" } },
    { ...scan, consent: { ...scan.consent, expiresAt: "2026-12-06T05:00:00Z" } },
    { ...scan, consent: { ...scan.consent, maxCanaryAmount: "0" } },
    { ...scan, consent: { ...scan.consent, canary: "0xabc" } },
  ];
  for (const body of cases) assert.equal(await lookup(body), null, JSON.stringify(body));
  assert.equal(await lookup(scan, 404), null);
  const down = (async () => {
    throw new Error("offline");
  }) as typeof fetch;
  assert.equal(await sinonScanLookup("http://api.test", "hedera:testnet", down, now)("sc_1"), null);
});
