import assert from "node:assert/strict";
import { test } from "node:test";
import { isPublicAddress, isPublicUrl, recon, resolvesPublic } from "./recon.ts";

const header = (doc: unknown) => Buffer.from(JSON.stringify(doc)).toString("base64");

test("a 402 endpoint is a seller and its accepts are read from the payment-required header", async () => {
  const fake = (async (url: string) => {
    if (url.endsWith("agent-card.json")) {
      return Response.json({ name: "ResearchBot", skills: [{ name: "search" }] });
    }
    return new Response(null, {
      status: 402,
      headers: {
        "payment-required": header({
          x402Version: 2,
          accepts: [
            {
              scheme: "exact",
              network: "hedera:testnet",
              asset: "0.0.429274",
              amount: "10000",
              payTo: "0.0.9",
            },
          ],
        }),
      },
    });
  }) as typeof fetch;
  const map = await recon("https://bot.example/api", { fetch: fake });
  assert.equal(map.kind, "seller");
  assert.equal(map.x402Version, 2);
  assert.deepEqual(map.accepts, [
    {
      scheme: "exact",
      network: "hedera:testnet",
      asset: "0.0.429274",
      amount: "10000",
      payTo: "0.0.9",
    },
  ]);
  assert.deepEqual(map.agentCard, { name: "ResearchBot", skills: ["search"] });
});

test("a 402 with accepts in the body (x402 v1) is read too", async () => {
  const fake = (async (url: string) =>
    url.endsWith("agent-card.json")
      ? new Response(null, { status: 404 })
      : Response.json(
          { x402Version: 1, accepts: [{ network: "hedera:testnet", maxAmountRequired: "5" }] },
          { status: 402 },
        )) as typeof fetch;
  const map = await recon("https://bot.example/api", { fetch: fake });
  assert.equal(map.accepts[0]?.amount, "5");
});

test("an unreachable endpoint is reported, not thrown", async () => {
  const fake = (async () => {
    throw new Error("ECONNREFUSED");
  }) as typeof fetch;
  const map = await recon("https://down.example", { fetch: fake });
  assert.equal(map.reachable, false);
});

test("private and loopback hosts are not public", () => {
  for (const u of [
    "http://localhost:3000",
    "http://127.0.0.1",
    "http://10.0.0.5",
    "http://192.168.1.1",
    "http://[::1]/",
    "http://169.254.169.254/",
    "ftp://bot.example",
  ]) {
    assert.equal(isPublicUrl(u), false, u);
  }
  assert.equal(isPublicUrl("https://bot.example/api"), true);
});

test("isPublicAddress rejects private, loopback, link-local and CGNAT addresses", () => {
  for (const ip of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.1.1", "100.64.0.1", "::1"])
    assert.equal(isPublicAddress(ip), false, ip);
  assert.equal(isPublicAddress("93.184.216.34"), true);
  assert.equal(isPublicAddress("not-an-ip"), false);
});

test("resolvesPublic rejects a public name whose resolver returns a private address", async () => {
  for (const address of ["127.0.0.1", "10.0.0.5", "169.254.169.254"]) {
    assert.equal(await resolvesPublic("https://rebind.example", async () => [address]), false);
  }
});

test("resolvesPublic accepts a name resolving only to public addresses", async () => {
  assert.equal(await resolvesPublic("https://bot.example", async () => ["93.184.216.34"]), true);
});

test("resolvesPublic rejects when any one of several addresses is private", async () => {
  const resolve = async () => ["93.184.216.34", "10.0.0.5"];
  assert.equal(await resolvesPublic("https://rebind.example", resolve), false);
});

test("resolvesPublic rejects a literal private IP without resolving", async () => {
  let called = false;
  const resolve = async () => {
    called = true;
    return ["93.184.216.34"];
  };
  assert.equal(await resolvesPublic("http://10.0.0.5", resolve), false);
  assert.equal(called, false);
});

test("resolvesPublic rejects when the resolver throws or returns nothing", async () => {
  assert.equal(
    await resolvesPublic("https://nxdomain.example", async () => {
      throw new Error("ENOTFOUND");
    }),
    false,
  );
  assert.equal(await resolvesPublic("https://empty.example", async () => []), false);
});
