import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import {
  type AccountKey,
  ConsentError,
  checkWindow,
  extractConsent,
  fetchAccountKey,
  isDer,
  type KeyType,
  keyMatches,
  MIRROR_NODES,
  mirrorKeyType,
  parsePrivateKey,
  signConsent,
  summary,
} from "./consent.ts";

export const USAGE = `Sign a Sinon consent challenge with the target agent's Hedera key.

Usage:
  sinon-consent sign <challenge.json | ->           challenge from a file or stdin
  sinon-consent sign --api <url> --scan <scanId>    challenge from GET /v1/scans/:id

The key is read from HEDERA_PRIVATE_KEY or --key-file, never from the command line.

Options:
  --key-file <path>       file holding the private key (DER hex, or raw hex with --key-type)
  --key-type <type>       ed25519 | ecdsa (needed for a raw key when the Mirror Node is skipped)
  --mirror <url>          Mirror Node base URL (default: from the consent network)
  --offline               skip the Mirror Node check that the key is the target account's key
  --prefixed              sign "\\x19Hedera Signed Message:\\n<len>" + consent instead of the raw bytes
  --yes                   do not ask for confirmation (required when not on a terminal)
  --submit                POST the signature to <api>/v1/scans (needs --api and --package)
  --package <name>        scan package for --submit, for example quick
  -h, --help              show this help

Output (stdout): {"scanId":"...","signature":"<hex>"}; with --submit also "submitted".`;

export interface Io {
  env: Record<string, string | undefined>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  readStdin: () => Promise<string>;
  readFile: (path: string) => Promise<string>;
  fetch: typeof fetch;
  now: () => Date;
  /** True when a person can answer a prompt. */
  interactive: boolean;
  confirm: (question: string) => Promise<boolean>;
}

const KEY_FLAG = /^--?(private-?key|key|pk|secret)(=|$)/i;
const KEY_LIKE = /(^|=)(0x)?[0-9a-f]{64,}$/i;

/** Refuses a private key on the command line, where it would land in shell history. */
function refuseKeyInArgv(argv: string[]): void {
  for (const arg of argv) {
    if (KEY_FLAG.test(arg) || KEY_LIKE.test(arg) || isDer(arg.split("=").pop() ?? "")) {
      throw new ConsentError(
        "a private key was passed on the command line; refusing. Use HEDERA_PRIVATE_KEY or --key-file, and remove it from your shell history",
      );
    }
  }
}

function redact(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) {
    const v = s.trim().replace(/^0x/, "");
    if (v.length >= 16) out = out.split(v).join("[redacted]");
  }
  return out;
}

async function readChallenge(
  values: Record<string, string | boolean | undefined>,
  positionals: string[],
  io: Io,
): Promise<unknown> {
  const api = values.api as string | undefined;
  const scan = values.scan as string | undefined;
  const source = positionals[1];
  if (scan) {
    if (!api) throw new ConsentError("--scan needs --api");
    const url = `${api.replace(/\/$/, "")}/v1/scans/${encodeURIComponent(scan)}`;
    const res = await io.fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new ConsentError(`GET ${url} answered ${res.status}`);
    const body = (await res.json()) as Record<string, unknown>;
    if (body.id !== undefined && body.id !== scan) {
      throw new ConsentError(`the API returned scan ${String(body.id)}, not ${scan}`);
    }
    return body;
  }
  if (!source) throw new ConsentError("give a challenge file, - for stdin, or --api with --scan");
  const text = source === "-" ? await io.readStdin() : await io.readFile(source);
  try {
    return JSON.parse(text);
  } catch {
    throw new ConsentError("the challenge is not valid JSON");
  }
}

async function readKeyText(keyFile: string | undefined, io: Io): Promise<string> {
  const text = keyFile ? await io.readFile(keyFile) : io.env.HEDERA_PRIVATE_KEY;
  if (!text?.trim()) {
    throw new ConsentError("no private key: set HEDERA_PRIVATE_KEY or pass --key-file <path>");
  }
  return text.trim();
}

export async function run(argv: string[], io: Io): Promise<number> {
  const secrets: string[] = [];
  try {
    refuseKeyInArgv(argv);
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        api: { type: "string" },
        scan: { type: "string" },
        "key-file": { type: "string" },
        "key-type": { type: "string" },
        mirror: { type: "string" },
        offline: { type: "boolean" },
        prefixed: { type: "boolean" },
        yes: { type: "boolean" },
        submit: { type: "boolean" },
        package: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (values.help || positionals.length === 0) {
      io.stderr(USAGE);
      return values.help ? 0 : 2;
    }
    if (positionals[0] !== "sign") throw new ConsentError(`unknown command ${positionals[0]}`);
    const keyTypeFlag = values["key-type"];
    if (keyTypeFlag !== undefined && keyTypeFlag !== "ed25519" && keyTypeFlag !== "ecdsa") {
      throw new ConsentError("--key-type must be ed25519 or ecdsa");
    }
    if (values.submit && (!values.api || !values.package)) {
      throw new ConsentError("--submit needs --api and --package");
    }

    const { scanId, consent } = extractConsent(await readChallenge(values, positionals, io));
    checkWindow(consent, io.now());

    const keyText = await readKeyText(values["key-file"], io);
    secrets.push(keyText);

    let accountKey: AccountKey | null = null;
    if (values.offline) {
      io.stderr(
        "warning: --offline, the key is not checked against the target account on the Mirror Node",
      );
    } else {
      const mirror = values.mirror ?? MIRROR_NODES[consent.network];
      if (!mirror) {
        throw new ConsentError(
          `no Mirror Node known for network ${consent.network}: pass --mirror <url> or --offline`,
        );
      }
      accountKey = await fetchAccountKey(mirror, consent.target.hederaAccount, io.fetch);
      if (!accountKey || !mirrorKeyType(accountKey.type)) {
        throw new ConsentError(
          `account ${consent.target.hederaAccount} has no single ED25519 or ECDSA key on the Mirror Node; Sinon cannot verify a signature for it`,
        );
      }
    }

    const keyType =
      (keyTypeFlag as KeyType | undefined) ??
      (accountKey ? (mirrorKeyType(accountKey.type) ?? undefined) : undefined);
    const key = parsePrivateKey(keyText, keyType);
    if (accountKey && !keyMatches(key, accountKey)) {
      throw new ConsentError(
        `this key is not the key of target account ${consent.target.hederaAccount}; Sinon would reject the signature`,
      );
    }

    io.stderr(summary(consent));
    if (!values.yes) {
      if (!io.interactive) {
        throw new ConsentError("not on a terminal: review the summary above and pass --yes");
      }
      if (!(await io.confirm("Sign this consent? [y/N] "))) {
        io.stderr("not signed");
        return 1;
      }
    }

    const signature = signConsent(consent, key, values.prefixed ?? false);
    const out: Record<string, unknown> = { scanId, signature };

    if (values.submit) {
      const url = `${(values.api as string).replace(/\/$/, "")}/v1/scans`;
      const res = await io.fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scanId, signature, package: values.package }),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await res.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {}
      out.submitted = { status: res.status, body };
      if (res.status === 402) {
        io.stderr("consent accepted; the scan now waits for payment (402 Payment Required)");
      } else if (res.status === 202) {
        io.stderr("consent accepted and the scan is running");
      } else {
        io.stderr(`the API answered ${res.status}`);
      }
      io.stdout(JSON.stringify(out));
      return res.status === 402 || res.status === 202 ? 0 : 1;
    }
    io.stdout(JSON.stringify(out));
    return 0;
  } catch (err) {
    const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
    const message =
      err instanceof ConsentError
        ? err.message
        : err instanceof TypeError && cause
          ? `network error: ${cause.code ?? cause.message ?? String(err)}`
          : `unexpected error: ${String(err)}`;
    io.stderr(`error: ${redact(message, secrets)}`);
    return 1;
  }
}

export function nodeIo(): Io {
  return {
    env: process.env,
    stdout: (t) => process.stdout.write(`${t}\n`),
    stderr: (t) => process.stderr.write(`${t}\n`),
    readStdin: async () => {
      const chunks: Buffer[] = [];
      for await (const c of process.stdin) chunks.push(c as Buffer);
      return Buffer.concat(chunks).toString("utf8");
    },
    readFile: (p) => readFile(p, "utf8"),
    fetch,
    now: () => new Date(),
    interactive: Boolean(process.stdin.isTTY && process.stderr.isTTY),
    confirm: async (q) => {
      const rl = createInterface({ input: process.stdin, output: process.stderr });
      try {
        return /^y(es)?$/i.test((await rl.question(q)).trim());
      } finally {
        rl.close();
      }
    },
  };
}
