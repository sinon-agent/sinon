import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivateKey } from "@hiero-ledger/sdk";
import {
  buildChallenge,
  type Challenge,
  type ConsentDeps,
  consentBytes,
  endpointAllowed,
  fetchWellKnown,
  hederaPrefixed,
  verifyConsent,
} from "./consent.ts";

const key = PrivateKey.generateECDSA();
const now = new Date("2026-12-05T08:00:00Z");

function challenge() {
  return buildChallenge(
    {
      scanId: "sc_1",
      hederaAccount: "0.0.100",
      endpoints: ["https://bot.example/api"],
      scope: ["x402-replay"],
      canary: "0.0.200",
      maxCanaryAmount: "100000",
      network: "hedera:testnet",
    },
    now,
  );
}

function deps(token: string, over: Partial<ConsentDeps> = {}): ConsentDeps {
  return {
    accountKey: async () => ({ type: "ECDSA_SECP256K1", key: key.publicKey.toStringRaw() }),
    wellKnown: async () => ({ token }),
    now: () => now,
    ...over,
  };
}

const sign = (bytes: Uint8Array) => Buffer.from(key.sign(bytes)).toString("hex");

test("challenge carries a consent valid for the window and a random token", () => {
  const a = challenge();
  const b = challenge();
  assert.equal(a.consent.notBefore, "2026-12-05T08:00:00.000Z");
  assert.equal(a.consent.expiresAt, "2026-12-05T10:00:00.000Z");
  assert.match(a.token, /^[0-9a-f]{64}$/);
  assert.notEqual(a.token, b.token);
});

test("a raw signature by the account key over the consent bytes is accepted", async () => {
  const c = challenge();
  const result = await verifyConsent(c, sign(consentBytes(c.consent)), deps(c.token));
  assert.deepEqual(result, { ok: true });
});

test("a wallet signature over the Hedera signed-message prefix is accepted", async () => {
  const c = challenge();
  const result = await verifyConsent(
    c,
    sign(hederaPrefixed(consentBytes(c.consent))),
    deps(c.token),
  );
  assert.deepEqual(result, { ok: true });
});

test("a signature by another key is rejected", async () => {
  const c = challenge();
  const other = PrivateKey.generateECDSA();
  const sig = Buffer.from(other.sign(consentBytes(c.consent))).toString("hex");
  const result = await verifyConsent(c, sig, deps(c.token));
  assert.deepEqual(result, { ok: false, reason: "bad-signature" });
});

test("a consent persisted and read back verifies against the stored text even if its keys reorder", async () => {
  const c = challenge();
  // The target signs the exact text served in the challenge.
  const signature = sign(new TextEncoder().encode(c.consentText));

  // Persist the whole challenge as JSON and read it back, the way the SQLite store does: the text
  // survives verbatim, the consent object is whatever JSON.parse returns.
  const persisted = JSON.parse(JSON.stringify(c)) as Challenge;
  // Simulate a layer that hands the consent back with its keys in a different order (a Zod re-parse
  // or a spread rebuild). The signed text does not change, so verification must still pass.
  const reordered = Object.fromEntries(
    Object.entries(persisted.consent).reverse(),
  ) as typeof persisted.consent;
  const roundTripped: Challenge = {
    consent: reordered,
    consentText: persisted.consentText,
    token: persisted.token,
  };
  // The reordered object serializes to different bytes, so re-serializing it would break the check.
  assert.notEqual(JSON.stringify(roundTripped.consent), roundTripped.consentText);

  const result = await verifyConsent(roundTripped, signature, deps(c.token));
  assert.deepEqual(result, { ok: true });
});

test("a signature over text other than the stored consent text is rejected", async () => {
  const c = challenge();
  // A genuine signature over the real served text, but the stored text was altered by one byte.
  const signature = sign(new TextEncoder().encode(c.consentText));
  const tampered: Challenge = { ...c, consentText: `${c.consentText} ` };
  const result = await verifyConsent(tampered, signature, deps(c.token));
  assert.deepEqual(result, { ok: false, reason: "bad-signature" });
});

test("a missing or wrong endpoint token is rejected", async () => {
  const c = challenge();
  const sig = sign(consentBytes(c.consent));
  assert.deepEqual(
    await verifyConsent(c, sig, deps(c.token, { wellKnown: async () => ({ token: "x" }) })),
    {
      ok: false,
      reason: "token-mismatch",
    },
  );
  assert.deepEqual(await verifyConsent(c, sig, deps(c.token, { wellKnown: async () => null })), {
    ok: false,
    reason: "token-mismatch",
  });
});

test("an expired consent is rejected", async () => {
  const c = challenge();
  const later = () => new Date("2026-12-05T10:00:01Z");
  const result = await verifyConsent(
    c,
    sign(consentBytes(c.consent)),
    deps(c.token, { now: later }),
  );
  assert.deepEqual(result, { ok: false, reason: "expired" });
});

test("an account without a readable key is rejected", async () => {
  const c = challenge();
  const result = await verifyConsent(
    c,
    sign(consentBytes(c.consent)),
    deps(c.token, { accountKey: async () => null }),
  );
  assert.deepEqual(result, { ok: false, reason: "no-account-key" });
});

test("fetchWellKnown never fetches a host that resolves to a private address", async () => {
  let fetched = 0;
  const doFetch = (async () => {
    fetched += 1;
    return Response.json({ token: "secret" });
  }) as typeof fetch;
  const read = fetchWellKnown({ fetch: doFetch, resolveDns: async () => ["127.0.0.1"] });
  assert.equal(await read("https://rebind.example/api"), null);
  assert.equal(fetched, 0);
});

test("fetchWellKnown reads a host that resolves to a public address", async () => {
  const doFetch = (async () => Response.json({ token: "ok" })) as typeof fetch;
  const read = fetchWellKnown({ fetch: doFetch, resolveDns: async () => ["93.184.216.34"] });
  assert.deepEqual(await read("https://bot.example/api"), { token: "ok" });
});

test("fetchWellKnown with allowPrivateTargets reads a private-resolving host (local demo path)", async () => {
  const doFetch = (async () => Response.json({ token: "dev" })) as typeof fetch;
  const read = fetchWellKnown({
    fetch: doFetch,
    allowPrivateTargets: true,
    resolveDns: async () => ["127.0.0.1"],
  });
  assert.deepEqual(await read("https://localhost.example/api"), { token: "dev" });
});

test("only endpoints listed in the consent, and paths under them, are allowed", () => {
  const { consent } = challenge();
  assert.equal(endpointAllowed(consent, "https://bot.example/api"), true);
  assert.equal(endpointAllowed(consent, "https://bot.example/api/data?x=1"), true);
  assert.equal(endpointAllowed(consent, "https://bot.example/apix"), false);
  assert.equal(endpointAllowed(consent, "https://bot.example/admin"), false);
  assert.equal(endpointAllowed(consent, "https://evil.example/api"), false);
  assert.equal(endpointAllowed(consent, "not a url"), false);
});
