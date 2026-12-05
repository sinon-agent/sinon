import assert from "node:assert/strict";
import { test } from "node:test";
import type { LedgerEntry } from "@sinon/shared";
import { encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import { createModelRouter, type RouterConfig, type RouterScan } from "./model-router.ts";

const limits = {
  candidates: ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna"],
  maxTokens: 512,
  maxCalls: 2,
};
const cfg: RouterConfig = {
  baseUrls: ["https://primary.test/v1/metered", "https://backup.test/v1"],
  agents: { telemachus: limits, odysseus: limits, nestor: limits },
  budgetBps: 1000,
  maxPerCall: 50000n,
  maxPerDay: 1000000n,
  lane: "mainnet",
};

const paidDeep: RouterScan = { status: "running", package: "deep", payment: { amount: "3000000" } };

function provider(quote = "1367", opts: { primaryDown?: boolean; paidStatus?: number } = {}) {
  const seen: { url: string; paid: boolean; body?: { model: string; max_tokens: number } }[] = [];
  const fetch: typeof globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/v1/models")) {
      return Response.json({ data: [{ id: "openai/gpt-6-luna" }] });
    }
    if (opts.primaryDown && url.startsWith("https://primary.test")) throw new Error("ECONNRESET");
    const headers = new Headers(init?.headers);
    const paid = headers.has("payment-signature");
    seen.push({ url, paid, body: JSON.parse(String(init?.body)) });
    if (!paid) {
      return new Response(null, {
        status: 402,
        headers: {
          "payment-required": encodePaymentRequiredHeader({
            x402Version: 2,
            resource: { url },
            accepts: [
              {
                scheme: "exact",
                network: "eip155:137",
                amount: "1",
                asset: "0xp",
                payTo: "0xs",
                maxTimeoutSeconds: 300,
                extra: {},
              },
              {
                scheme: "exact",
                network: "eip155:8453",
                amount: quote,
                asset: "0xusdc",
                payTo: "0xs",
                maxTimeoutSeconds: 300,
                extra: {},
              },
            ],
          } as never),
        },
      });
    }
    await new Promise((r) => setTimeout(r, 5));
    return Response.json(
      { choices: [{ message: { content: "recon map" } }] },
      {
        status: opts.paidStatus ?? 200,
        headers: {
          "payment-response": encodePaymentResponseHeader({
            success: true,
            transaction: "0xabc",
            network: "eip155:8453",
          } as never),
        },
      },
    );
  }) as typeof globalThis.fetch;
  return { fetch, seen };
}

function setup(
  scan: RouterScan | null = paidDeep,
  p = provider(),
  over: Partial<RouterConfig> = {},
  pay?: () => Promise<string>,
) {
  const ledger: LedgerEntry[] = [];
  const payments: unknown[] = [];
  const router = createModelRouter(
    { ...cfg, ...over },
    {
      getScan: async () => scan,
      pay: async (pr) => {
        if (pay) return pay();
        payments.push(pr);
        return "signed";
      },
      ledger: async (e) => {
        ledger.push(e);
      },
      fetch: p.fetch,
    },
  );
  return { router, ledger, payments, seen: p.seen };
}

const ask = {
  scanId: "sc_1",
  agent: "telemachus" as const,
  messages: [{ role: "user" as const, content: "map it" }],
};

test("free paths are refused before any request: unpaid scan, free package, unknown scan", async () => {
  for (const scan of [
    { status: "pending", package: "deep" },
    { status: "running", package: "quick", payment: { amount: "250000" } },
    { status: "running", package: "rescan-free", payment: { amount: "0" } },
    null,
  ]) {
    const { router, seen } = setup(scan);
    await assert.rejects(router.complete(ask), { code: "free-path" });
    assert.equal(seen.length, 0);
  }
});

test("only the three AI agents may call", async () => {
  const { router } = setup();
  await assert.rejects(router.complete({ ...ask, agent: "calchas" as never }), {
    code: "not-ai-agent",
  });
});

test("quotes first, pays the Base option only, then logs the cost with its Basescan hash", async () => {
  const { router, ledger, payments, seen } = setup();
  const out = await router.complete(ask);
  assert.equal(out.content, "recon map");
  assert.equal(out.model, "openai/gpt-6-luna");
  assert.deepEqual(
    seen.map((s) => s.paid),
    [false, true],
  );
  assert.equal((payments[0] as { accepts: { network: string }[] }).accepts.length, 1);
  assert.equal(
    (payments[0] as { accepts: { network: string }[] }).accepts[0]?.network,
    "eip155:8453",
  );
  assert.equal(ledger[0]?.type, "cost");
  assert.equal(ledger[0]?.network, "eip155:8453");
  assert.equal(ledger[0]?.txId, "0xabc");
  assert.equal(ledger[0]?.amount, "1367");
  assert.equal(ledger[0]?.agent, "telemachus");
  assert.equal(router.spentOn("sc_1"), "1367");
});

test("a quote past the scan budget is refused and never paid", async () => {
  const { router, payments } = setup({ ...paidDeep, payment: { amount: "10000" } });
  await assert.rejects(router.complete(ask), { code: "budget" });
  assert.equal(payments.length, 0);
});

test("a quote past the per-call brake is refused", async () => {
  const { router, payments } = setup(paidDeep, provider("60000"));
  await assert.rejects(router.complete(ask), { code: "brake" });
  assert.equal(payments.length, 0);
});

test("each agent has a call limit per scan", async () => {
  const { router } = setup();
  await router.complete(ask);
  await router.complete(ask);
  await assert.rejects(router.complete(ask), { code: "call-limit" });
});

test("max_tokens is capped at the agent limit", async () => {
  const { router, seen } = setup();
  await router.complete({ ...ask, maxTokens: 99999 });
  assert.equal(seen[0]?.body?.max_tokens, 512);
});

test("falls back to the next provider when the first is unreachable", async () => {
  const { router, seen } = setup(paidDeep, provider("1367", { primaryDown: true }));
  await router.complete(ask);
  assert.ok(seen.every((s) => s.url.startsWith("https://backup.test")));
});

test("the dev provider is still gated and its calls are logged as not counted", async () => {
  const calls: string[] = [];
  const fetch = (async (url: string) => {
    calls.push(String(url));
    return Response.json({ choices: [{ message: { content: "dev answer" } }] });
  }) as typeof globalThis.fetch;
  const dev = { url: "https://dev.test/v1", apiKey: "k", model: "dev-model" };
  const free = setup(
    { status: "running", package: "quick", payment: { amount: "1" } },
    { fetch, seen: [] },
    { dev },
  );
  await assert.rejects(free.router.complete(ask), { code: "free-path" });
  const { router, ledger, payments } = setup(
    paidDeep,
    { fetch, seen: [] },
    { dev, lane: "testnet" },
  );
  const out = await router.complete(ask);
  assert.equal(out.dev, true);
  assert.equal(payments.length, 0);
  assert.match(ledger[0]?.purpose ?? "", /dev, not counted/);
  assert.equal(ledger[0]?.amount, undefined);
});

test("probe reads a quote per agent without paying", async () => {
  const { router, payments } = setup();
  const results = await router.probe({ telemachus: "a", odysseus: "b", nestor: "c" });
  assert.equal(results.filter((r) => r.quote === "1367").length, 6);
  assert.equal(payments.length, 0);
});

test("two parallel calls whose quotes fit the budget only once: one pays, one is refused", async () => {
  const { router, payments } = setup({ ...paidDeep, payment: { amount: "20000" } });
  const results = await Promise.allSettled([router.complete(ask), router.complete(ask)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.equal(refused.reason.code, "budget");
  assert.equal(payments.length, 1);
  assert.equal(router.spentOn("sc_1"), "1367");
});

test("a provider error after payment still writes the cost line and counts the spend", async () => {
  const { router, ledger } = setup(paidDeep, provider("1367", { paidStatus: 500 }));
  await assert.rejects(router.complete(ask), /answered 500 after payment/);
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0]?.type, "cost");
  assert.equal(ledger[0]?.txId, "0xabc");
  assert.equal(ledger[0]?.explorerUrl, "https://basescan.org/tx/0xabc");
  assert.match(ledger[0]?.purpose ?? "", /provider answered 500/);
  assert.equal(router.spentOn("sc_1"), "1367");
});

test("when signing fails nothing stays reserved and nothing is written", async () => {
  const { router, ledger } = setup(paidDeep, provider(), {}, async () => {
    throw new Error("signer offline");
  });
  await assert.rejects(router.complete(ask), /signer offline/);
  assert.equal(router.spentOn("sc_1"), "0");
  assert.equal(ledger.length, 0);
});
