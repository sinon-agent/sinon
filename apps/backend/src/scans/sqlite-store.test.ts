import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ScanEvent } from "@sinon/shared";
import { sqliteStore } from "./sqlite-store.ts";
import type { Scan, ScanStore } from "./store.ts";

const dir = mkdtempSync(join(process.env.CLAUDE_JOB_DIR ?? tmpdir(), "sinon-sqlite-"));
after(() => rmSync(dir, { recursive: true, force: true }));

type NewScan = Parameters<ScanStore["create"]>[0];

function fields(over: Partial<NewScan> = {}): NewScan {
  return {
    id: `sc_${Math.random().toString(16).slice(2, 18)}`,
    status: "awaiting_consent",
    target: { endpoint: "https://bot.example/api", reachable: true, kind: "seller", accepts: [] },
    challenge: {
      consent: {
        domain: "sinonai.xyz",
        version: "1",
        scanId: "sc_x",
        target: { hederaAccount: "0.0.100", endpoints: ["https://bot.example/api"] },
        scope: ["x402-replay"],
        canary: "0.0.200",
        maxCanaryAmount: "100000",
        network: "hedera:testnet",
        notBefore: "2026-12-01T00:00:00.000Z",
        expiresAt: "2026-12-01T02:00:00.000Z",
      },
      token: "secret-well-known-token",
    },
    consentVerified: false,
    ...over,
  } as NewScan;
}

test("sqlite store round-trips create, get and update", async () => {
  const store = sqliteStore(join(dir, "roundtrip.db"));
  const created = await store.create(fields({ id: "sc_round" }));
  assert.equal(created.findings.length, 0);
  assert.equal(created.events.length, 0);
  assert.ok(created.createdAt);

  const got = await store.get("sc_round");
  assert.equal(got?.id, "sc_round");
  assert.equal(got?.challenge.token, "secret-well-known-token");

  const updated = await store.update("sc_round", {
    status: "done",
    verdict: "fail",
    findings: ["patroclus"],
    payment: {
      txId: "0.0.1@1",
      payer: "0.0.999",
      network: "hedera:testnet",
      amount: "260000",
      asset: "0.0.429274",
    },
  });
  assert.equal(updated.status, "done");

  const reread = await store.get("sc_round");
  assert.equal(reread?.verdict, "fail");
  assert.deepEqual(reread?.findings, ["patroclus"]);
  assert.equal(reread?.payment?.payer, "0.0.999");
});

test("update on an unknown scan throws", async () => {
  const store = sqliteStore(join(dir, "unknown.db"));
  await assert.rejects(() => store.update("sc_missing", { status: "done" }));
});

test("events persist across writes and survive reopening the store", async () => {
  const path = join(dir, "events.db");
  const event: ScanEvent = {
    scanId: "sc_evt",
    ts: "2026-12-01T00:00:01.000Z",
    agent: "patroclus",
    step: "replay",
    status: "done",
  };
  {
    const store = sqliteStore(path);
    await store.create(fields({ id: "sc_evt" }));
    const scan = (await store.get("sc_evt")) as Scan;
    await store.update("sc_evt", { events: [...scan.events, event] });
  }
  // Reopen from the same file: a fresh process would see exactly this.
  const reopened = sqliteStore(path);
  const scan = await reopened.get("sc_evt");
  assert.equal(scan?.events.length, 1);
  assert.deepEqual(scan?.events[0], event);
});

/** create stamps its own createdAt, so set a deterministic one afterwards for ordering. */
async function seedAt(
  store: ScanStore,
  id: string,
  createdAt: string,
  over: Partial<NewScan>,
): Promise<void> {
  await store.create(fields({ id, ...over } as Partial<NewScan>));
  await store.update(id, { createdAt });
}

function withTarget(account: string): Partial<NewScan> {
  return {
    challenge: {
      ...fields().challenge,
      consent: {
        ...fields().challenge.consent,
        target: { hederaAccount: account, endpoints: ["https://bot.example/api"] },
      },
    },
  } as Partial<NewScan>;
}

function withPayer(payer: string): Partial<NewScan> {
  return {
    payment: {
      txId: `0.0.1@${payer}`,
      payer,
      network: "hedera:testnet",
      amount: "260000",
      asset: "0.0.429274",
    },
  } as Partial<NewScan>;
}

test("list matches payer and consent target, newest first, and excludes others", async () => {
  const store = sqliteStore(join(dir, "list.db"));
  // Paid by the owner's own wallet.
  await seedAt(store, "sc_payer", "2026-12-01T00:00:00.000Z", withPayer("0.0.500"));
  // Paid from a different wallet, but the agent account is the owner's.
  await seedAt(store, "sc_target", "2026-12-02T00:00:00.000Z", {
    ...withTarget("0.0.500"),
    ...withPayer("0.0.777"),
  });
  // Someone else entirely.
  await seedAt(store, "sc_other", "2026-12-03T00:00:00.000Z", {
    ...withTarget("0.0.900"),
    ...withPayer("0.0.901"),
  });

  const scans = await store.list("0.0.500");
  assert.deepEqual(
    scans.map((s) => s.id),
    ["sc_target", "sc_payer"],
  );
});

test("list includes a free rescan that has no payment", async () => {
  const store = sqliteStore(join(dir, "rescan.db"));
  await store.create(
    fields({
      id: "sc_rescan",
      status: "done",
      package: "rescan-free",
      parentId: "sc_parent",
      challenge: {
        ...fields().challenge,
        consent: {
          ...fields().challenge.consent,
          target: { hederaAccount: "0.0.600", endpoints: ["https://bot.example/api"] },
        },
      },
    } as Partial<NewScan>),
  );
  const scans = await store.list("0.0.600");
  assert.deepEqual(
    scans.map((s) => s.id),
    ["sc_rescan"],
  );
});
