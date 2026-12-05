import assert from "node:assert/strict";
import { test } from "node:test";
import type { Verdict } from "@sinon/ens";
import { type GateView, toGateView, verdictRoutes } from "./verdict.ts";

const ADDR = "0xca5f37b0957520461a59c3d54b615cf9de7addae" as const;

interface Body {
  name: string;
  target: string | null;
  address: string | null;
  isSafe: boolean;
  status: string;
  expiry: string | null;
  lastScan: string | null;
  reportHash: string | null;
  findings: string | null;
  ens: { status: string } | null;
}

function view(over: Partial<GateView>): GateView {
  return {
    address: ADDR,
    isSafe: false,
    status: "none",
    expiry: null,
    lastScan: null,
    reportHash: null,
    findings: null,
    ...over,
  };
}

const get = (deps: Parameters<typeof verdictRoutes>[0], name: string) =>
  verdictRoutes(deps).request(`/v1/verdict/${name}`);

test("a verified target reads as safe with a pass", async () => {
  const res = await get(
    { gate: async () => view({ isSafe: true, status: "pass", findings: "replay:none" }) },
    "0.0.11740250",
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as Body;
  assert.equal(body.isSafe, true);
  assert.equal(body.status, "pass");
  assert.equal(body.findings, "replay:none");
  assert.equal(body.address, ADDR);
});

test("an unsafe target reads as blocked with a fail", async () => {
  const res = await get(
    { gate: async () => view({ isSafe: false, status: "fail", findings: "replay:critical" }) },
    "0.0.11740245",
  );
  const body = (await res.json()) as Body;
  assert.equal(body.isSafe, false);
  assert.equal(body.status, "fail");
});

test("an unscanned target reads as unknown (none), never safe", async () => {
  const res = await get({ gate: async () => view({ isSafe: false, status: "none" }) }, "0.0.999");
  const body = (await res.json()) as Body;
  assert.equal(body.isSafe, false);
  assert.equal(body.status, "none");
});

test("the status is honest when the registry is unreachable", async () => {
  const res = await get(
    {
      gate: async () => {
        throw new Error("rpc down");
      },
    },
    "0.0.999",
  );
  const body = (await res.json()) as Body;
  assert.equal(body.isSafe, false);
  assert.equal(body.status, "unreachable");
});

test("the status is not-configured when no gate is deployed on this network", async () => {
  const res = await get({ gate: null }, "0.0.999");
  const body = (await res.json()) as Body;
  assert.equal(body.isSafe, false);
  assert.equal(body.status, "not-configured");
});

test("an ENS name is resolved to its sinon:target before the gate read", async () => {
  const ensVerdict: Verdict = {
    status: "fail",
    lastScan: "2026-12-05T00:00:00.000Z",
    expires: "2027-01-04T00:00:00.000Z",
    findings: "replay:critical",
    reportHash: "0xabc",
    hcsTopic: "0.0.11740220",
    target: "0.0.11740245",
  };
  let readFor: string | undefined;
  const res = await get(
    {
      ens: async () => ensVerdict,
      gate: async (target) => {
        readFor = target;
        return view({ isSafe: false, status: "fail" });
      },
    },
    "achilles.sinonai.eth",
  );
  const body = (await res.json()) as Body;
  assert.equal(readFor, "0.0.11740245");
  assert.equal(body.target, "0.0.11740245");
  assert.equal(body.ens?.status, "fail");
});

test("a name with no resolvable Hedera target reads as none, not an error", async () => {
  const res = await get(
    { ens: async () => null, gate: async () => view({ isSafe: true, status: "pass" }) },
    "unknown.sinonai.eth",
  );
  const body = (await res.json()) as Body;
  assert.equal(body.target, null);
  assert.equal(body.status, "none");
  assert.equal(body.isSafe, false);
});

test("toGateView derives expired from the expiry and drops the zero report hash", () => {
  const now = new Date("2026-12-05T00:00:00.000Z");
  const expired = toGateView(
    ADDR,
    {
      status: "pass",
      lastScan: 1_700_000_000,
      expires: 1_700_000_100,
      reportHash: `0x${"0".repeat(64)}`,
      findings: "replay:none",
      isSafe: false,
    },
    now,
  );
  assert.equal(expired.status, "expired");
  assert.equal(expired.reportHash, null);
});
