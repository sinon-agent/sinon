import assert from "node:assert/strict";
import { test } from "node:test";
import { mirrorFetch } from "./networks.ts";

function scripted(answers: (number | Error)[]) {
  let calls = 0;
  const doFetch = (async () => {
    const a = answers[Math.min(calls, answers.length - 1)];
    calls += 1;
    if (a instanceof Error) throw a;
    return new Response(String(a), { status: a as number });
  }) as typeof fetch;
  return { doFetch, calls: () => calls };
}

test("mirrorFetch retries 503 and network errors, then returns the first good answer", async () => {
  const s = scripted([503, new Error("reset"), 429, 200]);
  const res = await mirrorFetch({ fetch: s.doFetch, baseDelayMs: 1 })("https://m/x");
  assert.equal(res.status, 200);
  assert.equal(s.calls(), 4);
});

test("mirrorFetch returns a 404 at once, without retrying", async () => {
  const s = scripted([404, 200]);
  const res = await mirrorFetch({ fetch: s.doFetch, baseDelayMs: 1 })("https://m/x");
  assert.equal(res.status, 404);
  assert.equal(s.calls(), 1);
});

test("mirrorFetch gives back the last 5xx after the last try, so callers read it as unknown", async () => {
  const s = scripted([503]);
  const res = await mirrorFetch({ fetch: s.doFetch, tries: 3, baseDelayMs: 1 })("https://m/x");
  assert.equal(res.status, 503);
  assert.equal(s.calls(), 3);
});

test("mirrorFetch rethrows when the last try fails at the network", async () => {
  const s = scripted([new Error("down")]);
  await assert.rejects(
    mirrorFetch({ fetch: s.doFetch, tries: 2, baseDelayMs: 1 })("https://m/x"),
    /down/,
  );
  assert.equal(s.calls(), 2);
});
