import { PrivateKey } from "@hiero-ledger/sdk";

/**
 * The consent as the Sinon API serves it. Kept as the parsed JSON object so that
 * `JSON.stringify` reproduces the server's bytes exactly (same keys, same order).
 */
export interface Consent {
  domain: string;
  version: string;
  scanId: string;
  target: { hederaAccount: string; endpoints: string[]; ens?: string };
  scope: string[];
  canary: string;
  maxCanaryAmount: string;
  network: string;
  notBefore: string;
  expiresAt: string;
}

export const CONSENT_DOMAIN = "sinonai.xyz";
export const CONSENT_VERSION = "1";
/** Tolerated clock difference with the server before `notBefore`. */
export const CLOCK_SKEW_MS = 60_000;

const TOP_KEYS = new Set([
  "domain",
  "version",
  "scanId",
  "target",
  "scope",
  "canary",
  "maxCanaryAmount",
  "network",
  "notBefore",
  "expiresAt",
]);
const TARGET_KEYS = new Set(["hederaAccount", "endpoints", "ens"]);
const ACCOUNT = /^0\.0\.\d+$/;

export class ConsentError extends Error {}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Accepts the challenge response (`{scanId, consent, token, ...}`), the scan status
 * (`{id, consent, ...}`) or a bare consent. Returns the consent object untouched.
 */
export function extractConsent(input: unknown): { scanId: string; consent: Consent } {
  if (!isObject(input)) throw new ConsentError("challenge is not a JSON object");
  const raw = isObject(input.consent) ? input.consent : input;
  const consent = validateShape(raw);
  const wrapperId = raw === input ? undefined : (input.scanId ?? input.id);
  if (wrapperId !== undefined && wrapperId !== consent.scanId) {
    throw new ConsentError(
      `scan id ${String(wrapperId)} does not match the consent scan id ${consent.scanId}`,
    );
  }
  return { scanId: consent.scanId, consent };
}

function validateShape(raw: Record<string, unknown>): Consent {
  const extra = Object.keys(raw).filter((k) => !TOP_KEYS.has(k));
  if (extra.length) throw new ConsentError(`consent has unexpected fields: ${extra.join(", ")}`);
  if (raw.domain !== CONSENT_DOMAIN) {
    throw new ConsentError(`consent domain is ${JSON.stringify(raw.domain)}, expected sinonai.xyz`);
  }
  if (raw.version !== CONSENT_VERSION) {
    throw new ConsentError(`consent version is ${JSON.stringify(raw.version)}, expected "1"`);
  }
  if (typeof raw.scanId !== "string" || !raw.scanId)
    throw new ConsentError("consent has no scanId");
  const target = raw.target;
  if (!isObject(target)) throw new ConsentError("consent has no target");
  const extraTarget = Object.keys(target).filter((k) => !TARGET_KEYS.has(k));
  if (extraTarget.length) {
    throw new ConsentError(`consent target has unexpected fields: ${extraTarget.join(", ")}`);
  }
  if (typeof target.hederaAccount !== "string" || !ACCOUNT.test(target.hederaAccount)) {
    throw new ConsentError("consent target.hederaAccount is not a Hedera account id");
  }
  const endpoints = target.endpoints;
  if (
    !Array.isArray(endpoints) ||
    endpoints.length === 0 ||
    !endpoints.every((e) => typeof e === "string" && URL.canParse(e))
  ) {
    throw new ConsentError("consent target.endpoints must be a non-empty list of URLs");
  }
  if (target.ens !== undefined && typeof target.ens !== "string") {
    throw new ConsentError("consent target.ens must be a string");
  }
  if (
    !Array.isArray(raw.scope) ||
    raw.scope.length === 0 ||
    !raw.scope.every((s) => typeof s === "string")
  ) {
    throw new ConsentError("consent scope must be a non-empty list");
  }
  if (typeof raw.canary !== "string" || !ACCOUNT.test(raw.canary)) {
    throw new ConsentError("consent canary is not a Hedera account id");
  }
  if (typeof raw.maxCanaryAmount !== "string" || !/^\d+$/.test(raw.maxCanaryAmount)) {
    throw new ConsentError("consent maxCanaryAmount must be an atomic amount string");
  }
  if (typeof raw.network !== "string" || !raw.network) {
    throw new ConsentError("consent has no network");
  }
  for (const k of ["notBefore", "expiresAt"] as const) {
    if (typeof raw[k] !== "string" || Number.isNaN(Date.parse(raw[k] as string))) {
      throw new ConsentError(`consent ${k} is not a date`);
    }
  }
  return raw as unknown as Consent;
}

/** Refuses a consent the server would reject as expired, or one not valid yet. */
export function checkWindow(consent: Consent, now: Date): void {
  const t = now.getTime();
  if (t > Date.parse(consent.expiresAt)) {
    throw new ConsentError(`consent expired at ${consent.expiresAt}, request a new challenge`);
  }
  if (t + CLOCK_SKEW_MS < Date.parse(consent.notBefore)) {
    throw new ConsentError(`consent is not valid before ${consent.notBefore}`);
  }
}

/** The exact bytes the server verifies: UTF-8 of `JSON.stringify(consent)`. */
export function consentBytes(consent: Consent): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(consent));
}

/** `\x19Hedera Signed Message:\n<len><message>`, the form wallets sign. */
export function hederaPrefixed(message: Uint8Array): Uint8Array {
  const prefix = new TextEncoder().encode(`\x19Hedera Signed Message:\n${message.length}`);
  const out = new Uint8Array(prefix.length + message.length);
  out.set(prefix);
  out.set(message, prefix.length);
  return out;
}

export type KeyType = "ed25519" | "ecdsa";

/** Mirror Node `key._type` to our key type. */
export function mirrorKeyType(type: string): KeyType | null {
  if (type === "ED25519") return "ed25519";
  if (type === "ECDSA_SECP256K1") return "ecdsa";
  return null;
}

/** True when the text is DER-encoded (PKCS#8 for ED25519 or secp256k1). */
export function isDer(text: string): boolean {
  return /^30[0-9a-f]{2}020100/i.test(text.replace(/^0x/, ""));
}

/**
 * Parses a private key. Never lets the SDK's error text out: it can echo the key.
 * A raw 32-byte key is ambiguous, so it needs a type (flag or the account's Mirror Node key).
 */
export function parsePrivateKey(text: string, type?: KeyType): PrivateKey {
  const s = text.trim().replace(/^0x/, "");
  const raw = /^[0-9a-f]{64}$/i.test(s);
  if (raw && !type) {
    throw new ConsentError("the private key is raw hex: pass --key-type ed25519 or ecdsa");
  }
  let key: PrivateKey;
  try {
    if (isDer(s)) key = PrivateKey.fromStringDer(s);
    else if (raw && type === "ed25519") key = PrivateKey.fromStringED25519(s);
    else if (raw && type === "ecdsa") key = PrivateKey.fromStringECDSA(s);
    else throw new Error("format");
  } catch {
    throw new ConsentError(
      "the private key could not be parsed: use DER hex, or 32-byte raw hex with --key-type",
    );
  }
  if (type && keyTypeOf(key) !== type) {
    throw new ConsentError(`the private key is ${keyTypeOf(key)}, not ${type}`);
  }
  return key;
}

export function keyTypeOf(key: PrivateKey): KeyType {
  return key.type === "ED25519" ? "ed25519" : "ecdsa";
}

/** Hex signature over the consent bytes, checked locally before it is returned. */
export function signConsent(consent: Consent, key: PrivateKey, prefixed = false): string {
  const bytes = consentBytes(consent);
  const message = prefixed ? hederaPrefixed(bytes) : bytes;
  const signature = key.sign(message);
  if (!key.publicKey.verify(message, signature)) {
    throw new ConsentError("local signature check failed");
  }
  return Buffer.from(signature).toString("hex");
}

export const MIRROR_NODES: Record<string, string> = {
  "hedera:testnet": "https://testnet.mirrornode.hedera.com",
  "hedera:mainnet": "https://mainnet-public.mirrornode.hedera.com",
};

export interface AccountKey {
  type: string;
  key: string;
}

/** Reads the account key from the Mirror Node; null when the account or key is absent. */
export async function fetchAccountKey(
  mirror: string,
  account: string,
  doFetch: typeof fetch = fetch,
): Promise<AccountKey | null> {
  const res = await doFetch(`${mirror.replace(/\/$/, "")}/api/v1/accounts/${account}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new ConsentError(`Mirror Node answered ${res.status} for ${account}`);
  const body = (await res.json()) as { key?: { _type?: string; key?: string } | null };
  if (!body.key?._type || !body.key.key) return null;
  return { type: body.key._type, key: body.key.key };
}

/** True when the private key's public half is exactly the account's key. */
export function keyMatches(key: PrivateKey, account: AccountKey): boolean {
  return (
    mirrorKeyType(account.type) === keyTypeOf(key) &&
    key.publicKey.toStringRaw().toLowerCase() === account.key.toLowerCase()
  );
}

/** Human summary of what the key is about to approve. */
export function summary(consent: Consent): string {
  const t = consent.target;
  return [
    "You are about to authorize a Sinon scan:",
    `  scan id          ${consent.scanId}`,
    `  target account   ${t.hederaAccount}${t.ens ? ` (${t.ens})` : ""}`,
    `  endpoints        ${t.endpoints.join(", ")}`,
    `  scope            ${consent.scope.join(", ")}`,
    `  canary account   ${consent.canary}`,
    `  max canary       ${consent.maxCanaryAmount} (atomic units)`,
    `  network          ${consent.network}`,
    `  valid            ${consent.notBefore} to ${consent.expiresAt}`,
  ].join("\n");
}
