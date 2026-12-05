import assert from "node:assert/strict";
import { test } from "node:test";
import { createTeamDirectory, readTeamAccounts, TEAM, TEAM_UNVERIFIED } from "./team.ts";

const b64 = (v: unknown) =>
  Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64");
const list = (accounts: string[], network = "hedera:testnet") => ({
  v: 1,
  type: "team-accounts",
  network,
  accounts,
  ts: "2026-12-06T00:00:00.000Z",
});

function mirror(messages: unknown[], counter = { calls: 0 }) {
  return (async () => {
    counter.calls++;
    return new Response(
      JSON.stringify({
        messages: messages.map((m, i) => ({
          sequence_number: messages.length - i,
          message: b64(m),
        })),
      }),
      { status: 200 },
    );
  }) as typeof fetch;
}

test("the reader takes the newest list for this network and skips cards and junk", async () => {
  const fake = mirror([
    "garbage",
    { v: 1, type: "agent-card", name: "Sinon" },
    list(["0.0.9"], "hedera:mainnet"),
    list(["0.0.1", "0.0.2"]),
    list(["0.0.1"]),
  ]);
  const got = await readTeamAccounts("hedera:testnet", "0.0.100", fake);
  assert.deepEqual(got?.accounts, ["0.0.1", "0.0.2"]);
});

test("a listed payer is team, anyone else is not", async () => {
  const dir = createTeamDirectory({
    network: "hedera:testnet",
    topicId: "0.0.100",
    fetch: mirror([list(["0.0.1"])]),
  });
  assert.equal(await dir.teamOf("0.0.1"), TEAM);
  assert.equal(await dir.teamOf("0.0.5555"), undefined);
  assert.equal(await dir.teamOf(undefined), undefined);
});

test("an unreadable list tags the payer unverified, never as revenue", async () => {
  const down = (async () => new Response("", { status: 503 })) as typeof fetch;
  const dir = createTeamDirectory({ network: "hedera:testnet", topicId: "0.0.100", fetch: down });
  assert.equal(await dir.teamOf("0.0.5555"), TEAM_UNVERIFIED);
  const empty = createTeamDirectory({
    network: "hedera:testnet",
    topicId: "0.0.100",
    fetch: mirror([]),
  });
  assert.equal(await empty.teamOf("0.0.5555"), TEAM_UNVERIFIED);
});

test("the list is cached for the ttl, then read again", async () => {
  const counter = { calls: 0 };
  let t = 0;
  const dir = createTeamDirectory({
    network: "hedera:testnet",
    topicId: "0.0.100",
    fetch: mirror([list(["0.0.1"])], counter),
    ttlMs: 1000,
    now: () => t,
  });
  await dir.teamOf("0.0.1");
  await dir.teamOf("0.0.2");
  assert.equal(counter.calls, 1);
  t = 1500;
  await dir.teamOf("0.0.1");
  assert.equal(counter.calls, 2);
});
