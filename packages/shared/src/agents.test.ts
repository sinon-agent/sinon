import assert from "node:assert/strict";
import { test } from "node:test";
import { AI_AGENTS, AI_PACKAGES, Package } from "./agents.ts";

test("free packages never appear in AI_PACKAGES", () => {
  for (const free of ["recon", "quick", "rescan-free"] as const) {
    assert.equal((AI_PACKAGES as readonly string[]).includes(free), false, free);
  }
  for (const p of AI_PACKAGES) assert.ok(Package.options.includes(p));
});

test("only the three quarantined agents may call a model", () => {
  assert.deepEqual([...AI_AGENTS].sort(), ["nestor", "odysseus", "telemachus"]);
});
