import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivateKey } from "@hiero-ledger/sdk";
// The backend's real verifier, so the CLI is proven against the code that decides (test only).
import {
  buildChallenge,
  type Challenge,
  type ConsentDeps,
  verifyConsent,
} from "@sinon/backend/src/ajax/consent.ts";
import {
  checkWindow,
  extractConsent,
  keyMatches,
  parsePrivateKey,
  signConsent,
} from "./consent.ts";

const now = new Date("2026-12-06T05:00:00Z");

function challenge(): Challenge {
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

function deps(key: PrivateKey, token: string): ConsentDeps {
  return {
    accountKey: async () => ({
      type: key.type === "ED25519" ? "ED25519" : "ECDSA_SECP256K1",
      key: key.publicKey.toStringRaw(),
    }),
    wellKnown: async () => ({ token }),
    now: () => now,
  };
}

/** What the CLI sees: the challenge as it crossed the wire. */
const wire = (c: Challenge) =>
  JSON.parse(JSON.stringify({ scanId: c.consent.scanId, consent: c.consent, token: c.token }));

for (const [name, gen] of [
  ["ED25519", () => PrivateKey.generateED25519()],
  ["ECDSA", () => PrivateKey.generateECDSA()],
] as const) {
  test(`${name}: the backend verifier accepts the CLI signature (raw and prefixed)`, async () => {
    const key = gen();
    const c = challenge();
    const { consent } = extractConsent(wire(c));
    for (const prefixed of [false, true]) {
      const sig = signConsent(consent, parsePrivateKey(key.toStringDer()), prefixed);
      assert.deepEqual(await verifyConsent(c, sig, deps(key, c.token)), { ok: true });
    }
  });

  test(`${name}: a raw hex key with its type signs the same way`, async () => {
    const key = gen();
    const c = challenge();
    const type = name === "ED25519" ? "ed25519" : "ecdsa";
    const sig = signConsent(
      extractConsent(wire(c)).consent,
      parsePrivateKey(key.toStringRaw(), type),
    );
    assert.deepEqual(await verifyConsent(c, sig, deps(key, c.token)), { ok: true });
  });
}

test("a field changed after signing is rejected by the backend verifier", async () => {
  const key = PrivateKey.generateECDSA();
  const c = challenge();
  const sig = signConsent(extractConsent(wire(c)).consent, key);
  const tampered: Challenge = {
    ...c,
    consent: { ...c.consent, maxCanaryAmount: "999999999" },
  };
  assert.deepEqual(await verifyConsent(tampered, sig, deps(key, c.token)), {
    ok: false,
    reason: "bad-signature",
  });
});

test("a signature by another key is rejected by the backend verifier", async () => {
  const owner = PrivateKey.generateED25519();
  const other = PrivateKey.generateED25519();
  const c = challenge();
  const sig = signConsent(extractConsent(wire(c)).consent, other);
  assert.deepEqual(await verifyConsent(c, sig, deps(owner, c.token)), {
    ok: false,
    reason: "bad-signature",
  });
});

test("a consent with keys reordered signs different bytes and fails", async () => {
  const key = PrivateKey.generateECDSA();
  const c = challenge();
  const { domain, ...rest } = c.consent;
  const reordered = { ...rest, domain };
  const sig = signConsent(extractConsent(reordered).consent, key);
  assert.equal((await verifyConsent(c, sig, deps(key, c.token))).ok, false);
});

test("accepts the challenge, the scan status and a bare consent", () => {
  const c = challenge();
  assert.equal(extractConsent(wire(c)).scanId, "sc_1");
  assert.equal(extractConsent({ id: "sc_1", status: "x", consent: c.consent }).scanId, "sc_1");
  assert.equal(extractConsent(JSON.parse(JSON.stringify(c.consent))).scanId, "sc_1");
});

test("refuses a wrong domain, version, extra field or mismatched scan id", () => {
  const c = JSON.parse(JSON.stringify(challenge().consent));
  assert.throws(() => extractConsent({ ...c, domain: "evil.example" }), /domain/);
  assert.throws(() => extractConsent({ ...c, version: "2" }), /version/);
  assert.throws(() => extractConsent({ ...c, note: "x" }), /unexpected fields: note/);
  assert.throws(
    () => extractConsent({ ...c, target: { ...c.target, extra: 1 } }),
    /target has unexpected/,
  );
  assert.throws(() => extractConsent({ scanId: "sc_2", consent: c }), /does not match/);
});

test("refuses an expired consent and one not valid yet", () => {
  const { consent } = extractConsent(JSON.parse(JSON.stringify(challenge().consent)));
  checkWindow(consent, now);
  assert.throws(() => checkWindow(consent, new Date("2026-12-06T07:00:01Z")), /expired/);
  assert.throws(() => checkWindow(consent, new Date("2026-12-06T04:58:00Z")), /not valid before/);
});

test("key parsing never echoes the key and needs a type for raw hex", () => {
  const key = PrivateKey.generateED25519();
  const raw = key.toStringRaw();
  assert.throws(() => parsePrivateKey(raw), /--key-type/);
  for (const bad of [`zz${raw}`, `302e020100${raw}zz`]) {
    assert.throws(
      () => parsePrivateKey(bad),
      (e: Error) => !e.message.includes(raw.slice(4, 20)),
    );
  }
  assert.throws(() => parsePrivateKey(key.toStringDer(), "ecdsa"), /is ed25519, not ecdsa/);
});

test("keyMatches compares type and public key", () => {
  const key = PrivateKey.generateECDSA();
  const account = { type: "ECDSA_SECP256K1", key: key.publicKey.toStringRaw() };
  assert.equal(keyMatches(key, account), true);
  assert.equal(keyMatches(PrivateKey.generateECDSA(), account), false);
  assert.equal(keyMatches(key, { ...account, type: "ED25519" }), false);
});
