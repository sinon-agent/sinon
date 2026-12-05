import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const NODE_ONLY = [/^node:/, /^@sinon\/hedera/, /^@hiero-ledger\//, /^fs$/, /^crypto$/];

/** Every module reachable from `entry` through relative imports, with its bare imports. */
function graph(entry: string, seen = new Map<string, string[]>()): Map<string, string[]> {
  if (seen.has(entry)) return seen;
  const src = readFileSync(entry, "utf8");
  const specs = [...src.matchAll(/(?:import|export)\s[^;]*?from\s+"([^"]+)"/g)].map(
    (m) => m[1] as string,
  );
  seen.set(
    entry,
    specs.filter((s) => !s.startsWith(".")),
  );
  for (const s of specs.filter((s) => s.startsWith("."))) graph(join(dirname(entry), s), seen);
  return seen;
}

test("the browser entry never reaches a Node-only module", () => {
  const offenders: string[] = [];
  for (const [file, bare] of graph(join(here, "index.ts"))) {
    for (const spec of bare)
      if (NODE_ONLY.some((r) => r.test(spec))) offenders.push(`${file}: ${spec}`);
    if (/\bBuffer\./.test(readFileSync(file, "utf8"))) offenders.push(`${file}: Buffer`);
  }
  assert.deepEqual(offenders, []);
});

test("the node entry still exposes the publisher and HCS-14", async () => {
  const node = await import("./node.ts");
  assert.equal(typeof node.publishScanResult, "function");
  assert.equal(typeof node.createAid, "function");
  assert.equal(typeof node.readVerdict, "function");
});
