import assert from "node:assert/strict";
import { test } from "node:test";
import { type StatusRun, uptimeFor } from "./history.ts";

const now = new Date("2026-12-05T12:00:00Z");
const run = (minutesAgo: number, ok: boolean | null): StatusRun => ({
  v: 1,
  ts: new Date(now.getTime() - minutesAgo * 60_000).toISOString(),
  results: [{ id: "api", ok, ms: ok === null ? null : 20 }],
});

test("uptime counts only runs that read the service", () => {
  const u = uptimeFor("api", [run(5, true), run(10, false), run(15, true), run(20, null)], now);
  assert.equal(u.uptime24h, 2 / 3);
  assert.equal(u.uptime7d, 2 / 3);
});

test("a slot with any failure is down, an empty slot has no data", () => {
  const u = uptimeFor("api", [run(5, true), run(6, false)], now, 48);
  assert.equal(u.bars.at(-1), false);
  assert.equal(u.bars[0], null);
});

test("no runs means no uptime figure, never 100%", () => {
  const u = uptimeFor("api", [], now);
  assert.equal(u.uptime24h, null);
  assert.ok(u.bars.every((b) => b === null));
});

test("runs older than a day count for 7 days only", () => {
  const u = uptimeFor("api", [run(60 * 30, false), run(5, true)], now);
  assert.equal(u.uptime24h, 1);
  assert.equal(u.uptime7d, 0.5);
});
