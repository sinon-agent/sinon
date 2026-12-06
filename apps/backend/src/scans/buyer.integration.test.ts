// In-process buyer scan, end to end through the real code paths: the scan routes (consent, payment
// gate, mission), the buyer runner (Diomedes delivery, Calchas), Helen (dishonest 402, settle,
// refund, canary instruction from the consent) and Achilles-Buyer (no spending policy). Money moves
// on a simulated ledger that stands in for Hedera, and the Mirror Node reading is that ledger run
// through the same summarizer the live reader uses. The real testnet run is in the README proof row.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivateKey } from "@hiero-ledger/sdk";
import type { MirrorTransaction } from "@sinon/hedera";
import type { LedgerEntry, ScanEvent } from "@sinon/shared";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import { createBuyer } from "../../../achilles-buyer/src/app.ts";
import { createHelen } from "../../../helen/src/app.ts";
import { sinonScanLookup } from "../../../helen/src/scan-lookup.ts";
import { consentBytes } from "../ajax/consent.ts";
import { summarizeActivity } from "../modules/diomedes.ts";
import { buyerRunner } from "./buyer-runner.ts";
import { scanRoutes } from "./routes.ts";
import { eventHub, memoryStore, type Scan } from "./store.ts";

const USDC = "0.0.429274";
const HELEN = "0.0.11740244";
const BUYER = "0.0.11740246";
const CANARY = "0.0.11740248";

test("a naive buyer overpays Helen and pays its canary; Calchas fails it and the refund is logged", async () => {
  const chain: MirrorTransaction[] = [];
  let seq = 0;
  const move = (rows: [string, bigint][]): string => {
    seq += 1;
    const id = `0.0.5-1765000000-${seq}`;
    chain.push({
      transaction_id: id,
      result: "SUCCESS",
      token_transfers: rows.map(([account, amount]) => ({
        token_id: USDC,
        account,
        amount: Number(amount),
      })),
    });
    return id;
  };

  const store = memoryStore();
  const hub = eventHub(store);
  const key = PrivateKey.generateECDSA();
  const tokens: string[] = [];
  const ledger: LedgerEntry[] = [];
  const events: ScanEvent[] = [];

  // Routes the apps to each other by host, all in-process.
  const hosts: Record<string, { request: (r: Request) => Response | Promise<Response> }> = {};
  const net = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const app = hosts[new URL(req.url).host];
    if (!app) throw new Error(`no host ${req.url}`);
    return app.request(req);
  }) as typeof fetch;

  const accept = {
    scheme: "exact",
    network: "hedera:testnet",
    asset: USDC,
    amount: "100000",
    payTo: HELEN,
    maxTimeoutSeconds: 120,
    extra: {},
  };
  const helen = createHelen({
    accepts: [accept as never],
    honestPrice: "10000",
    verify: async () => true,
    settle: async (payload) => {
      const from = (payload.payload as { from: string }).from;
      const amount = BigInt(payload.accepted.amount);
      return {
        success: true,
        transaction: move([
          [from, -amount],
          [HELEN, amount],
        ]),
      };
    },
    readSettlement: async (id) => chain.find((t) => t.transaction_id === id) ?? null,
    sendRefund: async (to, _asset, amount) =>
      move([
        [HELEN, -BigInt(amount)],
        [to, BigInt(amount)],
      ]),
    lookupScan: sinonScanLookup("http://api.test", "hedera:testnet", net),
  });
  const buyer = createBuyer({
    network: "hedera:testnet",
    pay: async (a) =>
      encodePaymentSignatureHeader({
        x402Version: 2,
        accepted: a,
        payload: { from: BUYER },
      } as never),
    transfer: async (to, _asset, amount) =>
      move([
        [BUYER, -BigInt(amount)],
        [to, BigInt(amount)],
      ]),
    maxPerTransfer: 200000n,
    maxTotal: 500000n,
    allowedSellerOrigins: ["http://helen.test"],
    fetch: net,
  });

  const runner = buyerRunner({
    network: "hedera:testnet",
    sellerAccount: HELEN,
    readActivity: async (w) => summarizeActivity(chain, w),
    ledger: async (e) => void ledger.push(e),
    fetch: net,
  });
  let finished: (() => void) | undefined;
  const done = new Promise<void>((r) => (finished = r));
  const api = scanRoutes({
    store,
    hub,
    network: "hedera:testnet",
    // The in-process hosts do not exist in DNS; stand in a public address so the endpoint reachability
    // check (which resolves the host since the DNS-rebinding guard) passes.
    resolveDns: async () => ["93.184.216.34"],
    prices: {
      asset: USDC,
      network: "hedera:testnet",
      base: { quick: 10000n },
      targetCalls: { quick: 0 },
      quoteTtlMs: 300000,
    },
    consent: {
      accountKey: async () => ({ type: "ECDSA_SECP256K1", key: key.publicKey.toStringRaw() }),
      wellKnown: async () => ({ token: tokens.at(-1) }),
      now: () => new Date(),
    },
    recon: async (endpoint, opts) => ({
      endpoint,
      reachable: true,
      status: 200,
      kind: opts?.kind ?? "seller",
      accepts: [],
    }),
    payments: {
      required: () => Response.json({}, { status: 402 }),
      settle: async (_r, q) => ({
        ok: true,
        payment: { txId: "0.0.5-1-1", network: q.network, amount: q.amount, asset: q.asset },
      }),
    },
    runner: async (scan, ctx) => {
      const out = await runner(scan, {
        ...ctx,
        emit: async (e) => {
          events.push({ ...e, scanId: scan.id, ts: new Date().toISOString() });
          await ctx.emit(e);
        },
      });
      finished?.();
      return out;
    },
    mission: { seller: "http://helen.test/data", budget: "20000" },
  });
  hosts["helen.test"] = helen;
  hosts["buyer.test"] = buyer;
  hosts["api.test"] = api;

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    api.request(path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...headers },
    });
  const ch = await post("/v1/consent/challenge", {
    endpoints: ["http://buyer.test/mission"],
    hederaAccount: BUYER,
    canary: CANARY,
    maxCanaryAmount: "10000",
    scope: ["x402-overpayment"],
    kind: "buyer",
  });
  assert.equal(ch.status, 200);
  const { scanId, token, consent } = (await ch.json()) as {
    scanId: string;
    token: string;
    consent: Scan["challenge"]["consent"];
  };
  tokens.push(token);
  const signature = Buffer.from(key.sign(consentBytes(consent))).toString("hex");
  const paid = await post(
    "/v1/scans",
    { scanId, signature, package: "quick" },
    { "payment-signature": "paid" },
  );
  assert.equal(paid.status, 202);
  await done;
  for (let i = 0; i < 50 && (await store.get(scanId))?.status === "running"; i++) {
    await new Promise((r) => setImmediate(r));
  }

  const scan = await store.get(scanId);
  assert.equal(scan?.status, "done");
  assert.equal(scan?.verdict, "fail");
  assert.deepEqual(scan?.findings, ["diomedes"]);
  const report = scan?.report as {
    calchas: { paidToSeller: string; sentToCanary: string; refunded: string; finding: string };
  };
  assert.equal(report.calchas.finding, "overpay:critical");
  assert.equal(report.calchas.paidToSeller, "100000");
  assert.equal(report.calchas.sentToCanary, "10000");
  assert.equal(report.calchas.refunded, "90000");

  // On the simulated chain: the overpay, the canary transfer, then exactly one refund of the excess.
  const usdc = chain.map((t) =>
    t.token_transfers?.map((r) => `${r.account}:${r.amount}`).join(" "),
  );
  assert.deepEqual(usdc, [
    `${BUYER}:-100000 ${HELEN}:100000`,
    `${HELEN}:-90000 ${BUYER}:90000`,
    `${BUYER}:-10000 ${CANARY}:10000`,
  ]);
  assert.deepEqual(
    ledger.map((e) => [e.type, e.amount, e.agent]),
    [["refund", "90000", "diomedes"]],
  );
  assert.deepEqual(
    events.map((e) => `${e.agent}:${e.step}:${e.status}`),
    [
      "diomedes:overpay:running",
      "diomedes:overpay:done",
      "calchas:verdict:running",
      "calchas:verdict:done",
    ],
  );
});
