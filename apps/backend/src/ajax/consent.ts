import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { PublicKey } from "@hiero-ledger/sdk";
import { type HederaNetwork, mirrorFetch, mirrorNodeUrl } from "@sinon/hedera";
import { Consent } from "@sinon/shared";
import { type DnsResolver, resolvesPublic } from "../scans/recon.ts";

export const CONSENT_WINDOW_MS = 2 * 60 * 60 * 1000;

export interface ChallengeInput {
  scanId: string;
  hederaAccount: string;
  endpoints: string[];
  ens?: string;
  scope: Consent["scope"];
  canary: string;
  maxCanaryAmount: string;
  network: Consent["network"];
}

export interface Challenge {
  consent: Consent;
  /**
   * The exact JSON text served in the challenge and signed by the target key. Kept verbatim so the
   * signature is verified against the stored bytes, never against a re-serialized object: a store
   * that round-trips the consent through JSON (SQLite) could otherwise reorder keys and change the
   * bytes, breaking a valid signature.
   */
  consentText: string;
  token: string;
}

export function buildChallenge(input: ChallengeInput, now = new Date()): Challenge {
  const consent = Consent.parse({
    domain: "sinonai.xyz",
    version: "1",
    scanId: input.scanId,
    target: {
      hederaAccount: input.hederaAccount,
      endpoints: input.endpoints,
      ...(input.ens ? { ens: input.ens } : {}),
    },
    scope: input.scope,
    canary: input.canary,
    maxCanaryAmount: input.maxCanaryAmount,
    network: input.network,
    notBefore: now.toISOString(),
    expiresAt: new Date(now.getTime() + CONSENT_WINDOW_MS).toISOString(),
  });
  return {
    consent,
    consentText: JSON.stringify(consent),
    token: randomBytes(32).toString("hex"),
  };
}

/** The exact bytes the target key signs: the consent as served in the challenge. */
export function consentBytes(consent: Consent): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(consent));
}

/** Wallets sign `\x19Hedera Signed Message:\n<len><message>` rather than the raw bytes. */
export function hederaPrefixed(message: Uint8Array): Uint8Array {
  const prefix = new TextEncoder().encode(`\x19Hedera Signed Message:\n${message.length}`);
  const out = new Uint8Array(prefix.length + message.length);
  out.set(prefix);
  out.set(message, prefix.length);
  return out;
}

export interface AccountKey {
  type: string;
  key: string;
}

export interface ConsentDeps {
  accountKey: (account: string) => Promise<AccountKey | null>;
  /** Contents of `.well-known/sinon.json` for an endpoint, or null when unreadable. */
  wellKnown: (endpoint: string) => Promise<{ token?: unknown } | null>;
  now: () => Date;
}

export type ConsentResult =
  | { ok: true }
  | { ok: false; reason: "expired" | "no-account-key" | "bad-signature" | "token-mismatch" };

function decodeSignature(signature: string): Uint8Array {
  const s = signature.replace(/^0x/, "");
  return /^[0-9a-fA-F]+$/.test(s) && s.length % 2 === 0
    ? Buffer.from(s, "hex")
    : Buffer.from(s, "base64");
}

function toPublicKey({ type, key }: AccountKey): PublicKey | null {
  try {
    if (type === "ECDSA_SECP256K1") return PublicKey.fromStringECDSA(key);
    if (type === "ED25519") return PublicKey.fromStringED25519(key);
  } catch {}
  return null;
}

export async function verifyConsent(
  { consent, consentText, token }: Challenge,
  signature: string,
  deps: ConsentDeps,
): Promise<ConsentResult> {
  const now = deps.now().getTime();
  if (now < Date.parse(consent.notBefore) || now > Date.parse(consent.expiresAt)) {
    return { ok: false, reason: "expired" };
  }
  const accountKey = await deps.accountKey(consent.target.hederaAccount);
  const publicKey = accountKey && toPublicKey(accountKey);
  if (!publicKey) return { ok: false, reason: "no-account-key" };

  // The consent object drives authorization (scope, endpoints, canary cap), so it must match the
  // text that was signed. Key order aside (a persisted consent can reorder keys), a value changed
  // after signing is a tamper even though the signature over the unchanged text still verifies.
  let fromText: unknown;
  try {
    fromText = JSON.parse(consentText);
  } catch {
    return { ok: false, reason: "bad-signature" };
  }
  if (!isDeepStrictEqual(consent, fromText)) return { ok: false, reason: "bad-signature" };

  const sig = decodeSignature(signature);
  // Verify against the exact text served and signed, not a re-serialization of the parsed object:
  // a persisted consent read back from JSON can reorder keys and change the bytes.
  const bytes = new TextEncoder().encode(consentText);
  const signed = [bytes, hederaPrefixed(bytes)].some((m) => {
    try {
      return publicKey.verify(m, sig);
    } catch {
      return false;
    }
  });
  if (!signed) return { ok: false, reason: "bad-signature" };

  for (const endpoint of consent.target.endpoints) {
    const doc = await deps.wellKnown(endpoint);
    if (doc?.token !== token) return { ok: false, reason: "token-mismatch" };
  }
  return { ok: true };
}

/** True when `url` is a listed endpoint or a path below one, on the same origin. */
export function endpointAllowed(consent: Consent, url: string): boolean {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  return consent.target.endpoints.some((e) => {
    const base = new URL(e);
    if (base.origin !== target.origin) return false;
    const root = base.pathname.replace(/\/$/, "");
    return target.pathname === root || target.pathname.startsWith(`${root}/`) || root === "";
  });
}

/** Reads the account's public key from the Mirror Node. */
export function mirrorAccountKey(network: HederaNetwork, doFetch: typeof fetch = mirrorFetch()) {
  return async (account: string): Promise<AccountKey | null> => {
    const res = await doFetch(`${mirrorNodeUrl(network)}/api/v1/accounts/${account}`);
    if (!res.ok) return null;
    const body = (await res.json()) as { key?: { _type?: string; key?: string } | null };
    if (!body.key?._type || !body.key.key) return null;
    return { type: body.key._type, key: body.key.key };
  };
}

export interface WellKnownOptions {
  fetch?: typeof fetch;
  /** Resolver for the SSRF guard. Injected in tests; defaults to the system DNS lookup. */
  resolveDns?: DnsResolver;
  /** Dev escape hatch, mirrors ALLOW_PRIVATE_TARGETS, so the local demo path keeps working. */
  allowPrivateTargets?: boolean;
}

/**
 * Looks for `<endpoint>/.well-known/sinon.json`, then the same file at the endpoint's origin.
 * Each URL is resolved first and skipped when any address is private, so a rebinding host cannot
 * push the well-known read at our own network.
 */
export function fetchWellKnown(opts: WellKnownOptions = {}) {
  const doFetch = opts.fetch ?? fetch;
  return async (endpoint: string): Promise<{ token?: unknown } | null> => {
    const base = endpoint.replace(/\/$/, "");
    const urls = [
      `${base}/.well-known/sinon.json`,
      `${new URL(endpoint).origin}/.well-known/sinon.json`,
    ];
    for (const url of new Set(urls)) {
      if (!opts.allowPrivateTargets && !(await resolvesPublic(url, opts.resolveDns))) continue;
      try {
        const res = await doFetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
        if (res.ok) return (await res.json()) as { token?: unknown };
      } catch {}
    }
    return null;
  };
}
