import assert from "node:assert/strict";
import { test } from "node:test";
import { createRateLimit, targetKey } from "./rate-limit.ts";

test("allows up to the limit per window, then refuses until the window resets", () => {
  const allow = createRateLimit({ limit: 2, windowMs: 1000 });
  assert.equal(allow("a", 0), true);
  assert.equal(allow("a", 10), true);
  assert.equal(allow("a", 20), false);
  assert.equal(allow("b", 20), true);
  assert.equal(allow("a", 1000), true);
});

test("paths on one origin share a key", () => {
  assert.equal(targetKey("https://bot.example/api/x"), targetKey("https://bot.example/other"));
});
