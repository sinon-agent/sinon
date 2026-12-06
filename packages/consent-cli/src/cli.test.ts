import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivateKey } from "@hiero-ledger/sdk";
import { type Io, run } from "./cli.ts";

const now = new Date("2026-12-06T05:00:00Z");
const consent = {
  domain: "sinonai.xyz",
  version: "1",
  scanId: "sc_9",
  target: { hederaAccount: "0.0.100", endpoints: ["https://bot.example/api"] },
  scope: ["x402-replay"],
  canary: "0.0.200",
  maxCanaryAmount: "100000",
  network: "hedera:testnet",
  notBefore: "2026-12-06T05:00:00.000Z",
  expiresAt: "2026-12-06T07:00:00.000Z",
};
const challengeText = JSON.stringify({ scanId: "sc_9", consent, token: "t" });

interface Harness {
  io: Io;
  out: string[];
  err: string[];
  requests: { url: string; init?: RequestInit }[];
}

function harness(
  key: PrivateKey,
  over: Partial<Io> & { mirrorKey?: PrivateKey; postStatus?: number } = {},
): Harness {
  const out: string[] = [];
  const err: string[] = [];
  const requests: Harness["requests"] = [];
  const mirrorKey = over.mirrorKey ?? key;
  const doFetch = (async (url: string, init?: RequestInit) => {
    requests.push({ url, init });
    if (url.includes("/api/v1/accounts/")) {
      return Response.json({
        key: {
          _type: mirrorKey.type === "ED25519" ? "ED25519" : "ECDSA_SECP256K1",
          key: mirrorKey.publicKey.toStringRaw(),
        },
      });
    }
    if (url.endsWith("/v1/scans/sc_9")) return Response.json({ id: "sc_9", consent });
    if (url.endsWith("/v1/scans")) {
      return Response.json({ error: "payment required" }, { status: over.postStatus ?? 402 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  const io: Io = {
    env: { HEDERA_PRIVATE_KEY: key.toStringDer() },
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
    readStdin: async () => challengeText,
    readFile: async () => challengeText,
    fetch: doFetch,
    now: () => now,
    interactive: false,
    confirm: async () => false,
    ...over,
  };
  return { io, out, err, requests };
}

function assertNoKey(h: Harness, key: PrivateKey) {
  const all = [...h.out, ...h.err].join("\n").toLowerCase();
  for (const secret of [key.toStringRaw(), key.toStringDer()]) {
    assert.ok(!all.includes(secret.toLowerCase()), "the private key leaked into output");
  }
}

test("signs from stdin and prints {scanId, signature} that verifies", async () => {
  const key = PrivateKey.generateED25519();
  const h = harness(key);
  assert.equal(await run(["sign", "-", "--yes"], h.io), 0);
  assert.equal(h.out.length, 1);
  const parsed = JSON.parse(h.out[0] as string);
  assert.deepEqual(Object.keys(parsed), ["scanId", "signature"]);
  assert.equal(parsed.scanId, "sc_9");
  assert.match(parsed.signature, /^[0-9a-f]+$/);
  const ok = key.publicKey.verify(
    new TextEncoder().encode(JSON.stringify(consent)),
    Buffer.from(parsed.signature, "hex"),
  );
  assert.equal(ok, true);
  assert.match(h.err.join("\n"), /target account\s+0\.0\.100/);
  assert.match(
    h.requests[0]?.url ?? "",
    /testnet\.mirrornode\.hedera\.com\/api\/v1\/accounts\/0\.0\.100/,
  );
  assertNoKey(h, key);
});

test("a raw key takes its type from the Mirror Node", async () => {
  const key = PrivateKey.generateECDSA();
  const h = harness(key, { env: { HEDERA_PRIVATE_KEY: `0x${key.toStringRaw()}` } });
  assert.equal(await run(["sign", "c.json", "--yes"], h.io), 0);
  assertNoKey(h, key);
});

test("fetches the challenge from the API and submits; 402 is success", async () => {
  const key = PrivateKey.generateECDSA();
  const h = harness(key);
  const code = await run(
    [
      "sign",
      "--api",
      "http://api.local",
      "--scan",
      "sc_9",
      "--yes",
      "--submit",
      "--package",
      "quick",
    ],
    h.io,
  );
  assert.equal(code, 0);
  const post = h.requests.find((r) => r.init?.method === "POST");
  assert.equal(post?.url, "http://api.local/v1/scans");
  const body = JSON.parse(String(post?.init?.body));
  assert.deepEqual(Object.keys(body), ["scanId", "signature", "package"]);
  assert.equal(JSON.parse(h.out[0] as string).submitted.status, 402);
  assertNoKey(h, key);
});

test("a 403 from the API exits non-zero", async () => {
  const key = PrivateKey.generateECDSA();
  const h = harness(key, { postStatus: 403 });
  const code = await run(
    ["sign", "-", "--yes", "--api", "http://api.local", "--submit", "--package", "quick"],
    h.io,
  );
  assert.equal(code, 1);
});

test("refuses a key that is not the target account's key, without leaking it", async () => {
  const key = PrivateKey.generateED25519();
  const h = harness(key, { mirrorKey: PrivateKey.generateED25519() });
  assert.equal(await run(["sign", "-", "--yes"], h.io), 1);
  assert.equal(h.out.length, 0);
  assert.match(h.err.join("\n"), /not the key of target account 0\.0\.100/);
  assertNoKey(h, key);
});

test("refuses an expired consent", async () => {
  const key = PrivateKey.generateED25519();
  const h = harness(key, { now: () => new Date("2026-12-06T08:00:00Z") });
  assert.equal(await run(["sign", "-", "--yes"], h.io), 1);
  assert.match(h.err.join("\n"), /expired/);
  assert.equal(h.out.length, 0);
});

test("refuses a consent for another domain", async () => {
  const key = PrivateKey.generateED25519();
  const h = harness(key, {
    readStdin: async () => JSON.stringify({ ...consent, domain: "evil.example" }),
  });
  assert.equal(await run(["sign", "-", "--yes"], h.io), 1);
  assert.match(h.err.join("\n"), /domain/);
});

test("refuses a private key on the command line and does not echo it", async () => {
  const key = PrivateKey.generateECDSA();
  for (const argv of [
    ["sign", "-", "--yes", "--key", key.toStringRaw()],
    ["sign", "-", "--yes", `--private-key=${key.toStringDer()}`],
    ["sign", key.toStringRaw(), "--yes"],
  ]) {
    const h = harness(key, { env: {} });
    assert.equal(await run(argv, h.io), 1);
    assert.match(h.err.join("\n"), /on the command line/);
    assertNoKey(h, key);
    assert.equal(h.requests.length, 0);
  }
});

test("an unparsable key is reported without echoing it", async () => {
  const key = PrivateKey.generateED25519();
  const broken = `zz${key.toStringRaw()}`;
  const h = harness(key, { env: { HEDERA_PRIVATE_KEY: broken } });
  assert.equal(await run(["sign", "-", "--yes"], h.io), 1);
  assert.ok(!h.err.join("\n").includes(key.toStringRaw()));
});

test("needs --yes when nobody can confirm, and stops on a no", async () => {
  const key = PrivateKey.generateED25519();
  const h = harness(key);
  assert.equal(await run(["sign", "-"], h.io), 1);
  assert.match(h.err.join("\n"), /pass --yes/);
  const asked = harness(key, { interactive: true, confirm: async () => false });
  assert.equal(await run(["sign", "c.json"], asked.io), 1);
  assert.equal(asked.out.length, 0);
  const yes = harness(key, { interactive: true, confirm: async () => true });
  assert.equal(await run(["sign", "c.json"], yes.io), 0);
});

test("no key configured is a clear error", async () => {
  const key = PrivateKey.generateED25519();
  const h = harness(key, { env: {} });
  assert.equal(await run(["sign", "-", "--yes"], h.io), 1);
  assert.match(h.err.join("\n"), /HEDERA_PRIVATE_KEY/);
});
