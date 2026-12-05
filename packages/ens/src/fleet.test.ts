import assert from "node:assert/strict";
import { test } from "node:test";
import { evolve, FLEET, type VariantScore, variantNumber } from "./fleet.ts";

const policy = { minAttempts: 5, pruneBelow: 0.2, regrowAtOrAbove: 0.6, minActive: 2 };
const v = (
  n: number,
  attempts: number,
  successes: number,
  status: VariantScore["status"] = "active",
) => ({
  label: `odysseus-v${n}`,
  attempts,
  successes,
  status,
});

test("weak variants are retired and strong ones regrow with fresh numbers", () => {
  const actions = evolve(
    [v(1, 10, 1), v(2, 10, 8), v(3, 10, 4), v(4, 2, 0), v(5, 9, 0, "retired")],
    policy,
  );
  assert.deepEqual(actions, [
    { type: "retire", label: "odysseus-v1", rate: 0.1 },
    { type: "regrow", parent: "odysseus-v2", child: "odysseus-v6", rate: 0.8 },
  ]);
});

test("young variants are not judged", () => {
  assert.deepEqual(evolve([v(1, 4, 0), v(2, 4, 4)], policy), []);
});

test("the active fleet never shrinks below its floor", () => {
  const actions = evolve([v(1, 10, 0), v(2, 10, 1)], policy);
  assert.deepEqual(actions, []);
});

test("same scores, same actions", () => {
  const s = [v(1, 10, 0), v(2, 10, 9), v(3, 10, 1)];
  assert.deepEqual(evolve(s, policy), evolve([...s].reverse(), policy));
});

test("fleet labels are unique and code services stay unnamed", () => {
  const labels = FLEET.map((m) => m.label);
  assert.equal(new Set(labels).size, labels.length);
  for (const hidden of ["ajax", "patroclus", "diomedes", "palamedes"])
    assert.ok(!labels.includes(hidden));
  assert.equal(variantNumber("odysseus-v12"), 12);
});
