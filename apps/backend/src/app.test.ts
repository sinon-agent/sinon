import assert from "node:assert/strict";
import { test } from "node:test";
import { app } from "./app.ts";

test("GET /health answers ok", async () => {
  const res = await app.request("/health");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});
