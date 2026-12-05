import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isStuck, lock, type RebalanceExecutor, RebalanceStore, resume } from "./machine.ts";
import { swapOutFromSpot } from "./quote.ts";

const store = () => new RebalanceStore(join(mkdtempSync(join(tmpdir(), "rb-")), "state.json"));

function fakeExec(failAt?: string) {
  const calls: string[] = [];
  const exec: RebalanceExecutor = {
    quote: async (amountIn) => {
      calls.push("quote");
      return {
        amountIn,
        swapOut: amountIn,
        lzFeeTinybar: 600_000_000n,
        acrossOut: amountIn - 10_000n,
        hbarUsd: 0.045,
        costUsd: 0.28,
        feePct: 0.011,
        expectedFillSeconds: 182,
      };
    },
    swap: async () => {
      calls.push("swap");
      if (failAt === "swap") throw new Error("swap failed");
      return "0.0.1@1.1";
    },
    send: async () => {
      calls.push("send");
      if (failAt === "send") throw new Error("lz down");
      return "0.0.1@2.2";
    },
    waitArrival: async () => {
      calls.push("wait");
    },
    across: async () => {
      calls.push("across");
      return "0xacross";
    },
  };
  return { exec, calls };
}

test("a rebalance runs every step once and ends DONE with all tx ids", async () => {
  const s = store();
  lock(s, 25_000_000n);
  const { exec, calls } = fakeExec();
  const done = await resume(s, exec);
  assert.equal(done.step, "DONE");
  assert.deepEqual(calls, ["quote", "swap", "send", "wait", "across"]);
  assert.deepEqual(done.txs, { swap: "0.0.1@1.1", send: "0.0.1@2.2", across: "0xacross" });
});

test("after a failure, resume continues without repeating finished steps", async () => {
  const s = store();
  lock(s, 25_000_000n);
  const first = fakeExec("send");
  await assert.rejects(resume(s, first.exec), /lz down/);
  assert.equal(s.load()?.step, "SEND");
  assert.equal(s.load()?.error, "lz down");
  const second = fakeExec();
  await resume(s, second.exec);
  assert.deepEqual(second.calls, ["send", "wait", "across"], "swap is never sent twice");
});

test("only one rebalance at a time", async () => {
  const s = store();
  lock(s, 1n);
  assert.throws(() => lock(s, 2n), /still at QUOTE/);
});

test("a step older than 15 minutes is stuck", () => {
  const s = store();
  const state = lock(s, 1n, new Date("2026-12-05T00:00:00Z"));
  assert.equal(isStuck(state, new Date("2026-12-05T00:10:00Z")), false);
  assert.equal(isStuck(state, new Date("2026-12-05T00:16:00Z")), true);
});

test("spot swap quote applies the pool fee and price", () => {
  const q96 = 2n ** 96n;
  // price 1.0, fee 0.05%: 5 USDC -> 4.9975 USDT0
  assert.equal(swapOutFromSpot(5_000_000n, q96, 500, true), 4_997_500n);
});
