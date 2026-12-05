// Writes a verdict to <ENS_IT_NAME> on Sepolia as Calchas and reads it back through the
// Universal Resolver. Runs only with ENS_IT=1. Needs CALCHAS_PRIVATE_KEY and SEPOLIA_RPC_URL.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setTextParameters } from "@ensdomains/ensjs/utils/v2";
import { type Address, createWalletClient, type Hex, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { ensPublicClient, readVerdict } from "./read.ts";
import type { Verdict } from "./verdict.ts";
import { writeVerdict } from "./write.ts";

const enabled = process.env.ENS_IT === "1";

test("Calchas writes a verdict and anyone reads it live", { skip: !enabled }, async () => {
  const name = process.env.ENS_IT_NAME ?? "achilles.sinonai.eth";
  const { resolverA, resolverB } = JSON.parse(
    readFileSync(new URL("../deployments/sepolia.json", import.meta.url), "utf8"),
  ) as { resolverA: Address; resolverB: Address };
  const rpc = process.env.SEPOLIA_RPC_URL;
  const pub = ensPublicClient(sepolia, rpc);
  const wallet = createWalletClient({
    chain: sepolia,
    transport: http(rpc),
    account: privateKeyToAccount(process.env.CALCHAS_PRIVATE_KEY as Hex),
  });
  const now = new Date();
  const verdict: Verdict = {
    status: (process.env.ENS_IT_STATUS as Verdict["status"]) ?? "fail",
    lastScan: now.toISOString(),
    expires: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
    findings: process.env.ENS_IT_FINDINGS ?? "replay:critical,overpay:none,injection:none",
    reportHash: process.env.ENS_IT_REPORT_HASH ?? "0x0",
    hcsTopic: "0.0.11740220",
    target: process.env.ENS_IT_TARGET ?? "0.0.11740245",
  };
  const hash = await writeVerdict(wallet, pub, { resolver: resolverB, name, verdict });
  console.log(`verdict written: https://sepolia.etherscan.io/tx/${hash}`);

  // Public RPCs are load-balanced; a node may lag the block that holds the write for a moment.
  let read = await readVerdict(pub, name);
  for (let i = 0; i < 10 && read?.lastScan !== verdict.lastScan; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    read = await readVerdict(pub, name);
  }
  assert.deepEqual(read, verdict);

  // Enhanced access control: Calchas may not touch any other key, nor the parent's resolver.
  const tryWrite = (address: Address, writeName: string, key: string) =>
    pub.simulateContract({
      account: wallet.account,
      address,
      ...(setTextParameters({ name: writeName, key, value: "x" }) as unknown as {
        abi: readonly unknown[];
        functionName: "setText";
        args: readonly unknown[];
      }),
    } as Parameters<typeof pub.simulateContract>[0]);
  await tryWrite(resolverB, name, "sinon:status"); // control: the same call on an allowed key passes
  await assert.rejects(tryWrite(resolverB, name, "description"), "other keys are refused");
  await assert.rejects(
    tryWrite(resolverA, "sinonai.eth", "sinon:status"),
    "parent resolver is refused",
  );
});
