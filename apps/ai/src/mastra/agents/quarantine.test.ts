import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * The quarantine (design rule 3 and 7): the AI agents hold no key, open no network of their own,
 * and touch no secret. The only way they reach a model is the injected caller. This guards that by
 * reading the agent and workflow source and refusing any import or reference that would break it.
 */

const dir = import.meta.dirname;
const FILES = [
  join(dir, "telemachus.ts"),
  join(dir, "odysseus.ts"),
  join(dir, "nestor.ts"),
  join(dir, "model-caller.ts"),
  join(dir, "..", "workflows", "agamemnon.ts"),
];

/** Things a quarantined agent must never pull in: network, filesystem, processes, env, wallets. */
const FORBIDDEN: { pattern: RegExp; why: string }[] = [
  { pattern: /\bfetch\s*\(/, why: "no network of its own" },
  {
    pattern: /from\s+["']node:(net|http|https|dgram|tls|child_process|fs)["']/,
    why: "no sockets, files or processes",
  },
  { pattern: /process\.env/, why: "no environment access" },
  { pattern: /\bprivateKey\b/i, why: "no key material" },
  { pattern: /from\s+["']viem["']/, why: "no wallet library" },
  { pattern: /@sinon\/backend/, why: "must not import the backend and its keys" },
];

for (const file of FILES) {
  test(`quarantine: ${file.split("/").slice(-2).join("/")} pulls in nothing forbidden`, () => {
    const src = readFileSync(file, "utf8");
    for (const { pattern, why } of FORBIDDEN) {
      assert.equal(pattern.test(src), false, `${file} must have ${why} (matched ${pattern})`);
    }
  });
}
