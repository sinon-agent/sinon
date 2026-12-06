import assert from "node:assert/strict";
import { test } from "node:test";
import { Hono } from "hono";
import { consentTokenRoutes } from "./consent-token.ts";

const SECRET = "s".repeat(40);
const NEW = "a1".repeat(32);

function setup(opts: { token?: string; adminSecret?: string }) {
  const app = new Hono();
  consentTokenRoutes(app, opts);
  const put = (body: unknown, auth?: string) =>
    app.request("/admin/token", {
      method: "PUT",
      headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}) },
      body: JSON.stringify(body),
    });
  const read = async () => (await app.request("/.well-known/sinon.json")).json();
  return { app, put, read };
}

test("serves the configured token, 404 without one", async () => {
  assert.deepEqual(await setup({ token: "tok" }).read(), { token: "tok" });
  const res = await setup({}).app.request("/.well-known/sinon.json");
  assert.equal(res.status, 404);
});

test("without an admin secret the route does not exist", async () => {
  const { put, read } = setup({ token: "tok" });
  assert.equal((await put({ token: NEW }, `Bearer ${SECRET}`)).status, 404);
  assert.deepEqual(await read(), { token: "tok" });
});

test("a wrong, missing or malformed secret is refused and the token stays", async () => {
  const { put, read } = setup({ token: "tok", adminSecret: SECRET });
  assert.equal((await put({ token: NEW })).status, 401);
  assert.equal((await put({ token: NEW }, `Bearer ${SECRET}x`)).status, 401);
  assert.equal((await put({ token: NEW }, SECRET)).status, 401);
  assert.equal((await put({ token: NEW }, "Bearer ")).status, 401);
  assert.deepEqual(await read(), { token: "tok" });
});

test("a malformed token is refused", async () => {
  const { put, read } = setup({ token: "tok", adminSecret: SECRET });
  for (const token of ["short", "Z".repeat(64), 42, null, `${NEW}00`]) {
    assert.equal((await put({ token }, `Bearer ${SECRET}`)).status, 400);
  }
  assert.deepEqual(await read(), { token: "tok" });
});

test("the right secret replaces the token without a restart", async () => {
  const { put, read } = setup({ adminSecret: SECRET });
  const res = await put({ token: NEW }, `Bearer ${SECRET}`);
  assert.equal(res.status, 200);
  assert.deepEqual(await read(), { token: NEW });
});
