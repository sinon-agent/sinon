import assert from "node:assert/strict";
import { test } from "node:test";
import { recordRevenue, settlementToLedger } from "./ledger.ts";

const requirements = {
  network: "hedera:testnet",
  asset: "0.0.0",
  amount: "1000000",
  payTo: "0.0.11740197",
};

test("a successful settle becomes a revenue line with a HashScan link", () => {
  const entry = settlementToLedger(
    {
      requirements,
      result: {
        success: true,
        transaction: "0.0.7162784@1796448586.681926226",
        payer: "0.0.11740246",
      },
    },
    { purpose: "scan:quick", scanId: "sc_1", ts: "2026-12-05T08:00:00.000Z" },
  );
  assert.deepEqual(entry, {
    v: 1,
    type: "revenue",
    lane: "testnet",
    network: "hedera:testnet",
    txId: "0.0.7162784@1796448586.681926226",
    explorerUrl: "https://hashscan.io/testnet/transaction/0.0.7162784@1796448586.681926226",
    asset: "0.0.0",
    amount: "1000000",
    counterparty: { account: "0.0.11740246" },
    purpose: "scan:quick",
    scanId: "sc_1",
    ts: "2026-12-05T08:00:00.000Z",
  });
});

test("failed settles and non-Hedera networks write nothing", () => {
  assert.equal(
    settlementToLedger(
      { requirements, result: { success: false, transaction: "" } },
      { purpose: "x" },
    ),
    null,
  );
  assert.equal(
    settlementToLedger(
      {
        requirements: { ...requirements, network: "eip155:8453" },
        result: { success: true, transaction: "0x1" },
      },
      { purpose: "x" },
    ),
    null,
  );
});

test("a team tag from the context lands in counterparty.team", () => {
  const entry = settlementToLedger(
    {
      requirements,
      result: { success: true, transaction: "0.0.7162784@1.2", payer: "0.0.11740246" },
    },
    { purpose: "scan:quick", team: "sinon", ts: "2026-12-05T08:00:00.000Z" },
  );
  assert.deepEqual(entry?.counterparty, { account: "0.0.11740246", team: "sinon" });
});

test("a payer with no tag stays untagged, and a settle with no payer has no counterparty", () => {
  const untagged = settlementToLedger(
    { requirements, result: { success: true, transaction: "0.0.7162784@1.2", payer: "0.0.5555" } },
    { purpose: "scan:quick", ts: "2026-12-05T08:00:00.000Z" },
  );
  assert.deepEqual(untagged?.counterparty, { account: "0.0.5555" });
  const noPayer = settlementToLedger(
    { requirements, result: { success: true, transaction: "0.0.7162784@1.2" } },
    { purpose: "scan:quick", ts: "2026-12-05T08:00:00.000Z" },
  );
  assert.equal(noPayer?.counterparty, undefined);
});

type AfterSettle = (ctx: unknown) => Promise<void>;
function fakeServer() {
  let hook: AfterSettle = async () => {};
  const server = {
    onAfterSettle(fn: AfterSettle) {
      hook = fn;
      return server;
    },
  };
  return { server: server as never, settle: (ctx: unknown) => hook(ctx) };
}
const settled = (payer: string) => ({
  requirements,
  result: { success: true, transaction: "0.0.7162784@1.2", payer },
});

test("recordRevenue tags a team payer from the live lookup", async () => {
  const { server, settle } = fakeServer();
  const written: unknown[] = [];
  recordRevenue(
    server,
    () => ({ purpose: "scan:quick" }),
    async (e) => written.push(e),
    undefined,
    async (a) => (a === "0.0.11740246" ? "sinon" : undefined),
  );
  await settle(settled("0.0.11740246"));
  await settle(settled("0.0.5555"));
  const tags = written.map((e) => (e as { counterparty?: { team?: string } }).counterparty?.team);
  assert.deepEqual(tags, ["sinon", undefined]);
});

test("recordRevenue tags the line unverified when the team lookup throws", async () => {
  const { server, settle } = fakeServer();
  const written: unknown[] = [];
  recordRevenue(
    server,
    () => ({ purpose: "scan:quick" }),
    async (e) => written.push(e),
    undefined,
    async () => {
      throw new Error("mirror node down");
    },
  );
  await settle(settled("0.0.5555"));
  assert.equal((written[0] as { counterparty: { team?: string } }).counterparty.team, "unverified");
});
