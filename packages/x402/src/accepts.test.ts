import assert from "node:assert/strict";
import { test } from "node:test";
import { type AcceptsInput, buildAccepts } from "./accepts.ts";
import { HBAR, USDC } from "./assets.ts";

const normal = { mode: "normal" as const, inferenceFunded: true, hbarLow: false };
const input = (over: Partial<AcceptsInput>): AcceptsInput => ({
  pkg: "deep",
  hedera: { network: "hedera:testnet", payTo: "0.0.11740197" },
  base: { network: "eip155:84532", payTo: "0x6f7d16e9f4FBF962dc0035332626Fa25733139E2" },
  price: { usdc: "3000000", hbarTinybar: "1000000000" },
  treasury: normal,
  ...over,
});
const networks = (r: ReturnType<typeof buildAccepts>) =>
  r.open
    ? r.accepts.map(
        (a) =>
          `${a.network}:${typeof a.price === "string" ? "usd" : (a.price as { asset: string }).asset}`,
      )
    : r.reason;

test("free packages take no payment", () => {
  assert.equal(networks(buildAccepts(input({ pkg: "recon" }))), "free");
  assert.equal(networks(buildAccepts(input({ pkg: "rescan-free" }))), "free");
});

test("deep in normal mode: USDC on Hedera first, Base second, never HBAR", () => {
  assert.deepEqual(networks(buildAccepts(input({}))), [
    `hedera:testnet:${USDC["hedera:testnet"]}`,
    "eip155:84532:usd",
  ]);
});

test("saving mode closes AI scans paid on Hedera but keeps Base", () => {
  const r = buildAccepts(input({ treasury: { ...normal, mode: "hemat" } }));
  assert.deepEqual(networks(r), ["eip155:84532:usd"]);
  const unfunded = buildAccepts(input({ treasury: { ...normal, inferenceFunded: false } }));
  assert.deepEqual(networks(unfunded), ["eip155:84532:usd"]);
});

test("without a Base option, saving mode closes AI scans entirely", () => {
  assert.equal(
    networks(buildAccepts(input({ base: undefined, treasury: { ...normal, mode: "hemat" } }))),
    "saving-mode",
  );
});

test("quick scan offers HBAR, first while gas is low", () => {
  assert.deepEqual(networks(buildAccepts(input({ pkg: "quick" }))), [
    `hedera:testnet:${USDC["hedera:testnet"]}`,
    `hedera:testnet:${HBAR}`,
  ]);
  assert.deepEqual(
    networks(buildAccepts(input({ pkg: "quick", treasury: { ...normal, hbarLow: true } }))),
    [`hedera:testnet:${HBAR}`, `hedera:testnet:${USDC["hedera:testnet"]}`],
  );
});

test("quick scan stays open in saving mode, everything closes in shutdown", () => {
  assert.equal(
    buildAccepts(input({ pkg: "quick", treasury: { ...normal, mode: "hemat" } })).open,
    true,
  );
  assert.equal(
    networks(buildAccepts(input({ pkg: "quick", treasury: { ...normal, mode: "shutdown" } }))),
    "shutdown",
  );
});
