import {
  AI_PACKAGES,
  type Consent,
  type LedgerEntry,
  Package,
  type ScanEvent,
} from "@sinon/shared";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import {
  buildChallenge,
  type ConsentDeps,
  endpointAllowed,
  verifyConsent,
} from "../ajax/consent.ts";
import { targetKey } from "../ajax/rate-limit.ts";
import { type PriceConfig, type Quote, quote, rescanQuote } from "./pricing.ts";
import { type DnsResolver, recon as defaultRecon, resolvesPublic } from "./recon.ts";
import {
  type EventHub,
  type Mission,
  type Module,
  newScanId,
  type Payment,
  type Scan,
  type ScanStore,
} from "./store.ts";

export const FREE_RESCAN_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;

export type SettleResult =
  | {
      ok: true;
      payment: Payment /** x402 PAYMENT-RESPONSE header value. */;
      responseHeader?: string;
    }
  | { ok: false; reason: string };

/** x402 seller seam. The Blocky402 implementation lives in `@sinon/x402` (A2). */
export interface PaymentGate {
  /** The 402 answer when a request carries no payment. */
  required(quote: Quote, resource: string): Response | Promise<Response>;
  /** Verifies and settles the attached payment. Nothing runs unless this returns ok. */
  settle(req: Request, quote: Quote, resource: string): Promise<SettleResult>;
}

export interface RunContext {
  emit(event: Omit<ScanEvent, "scanId" | "ts">): Promise<void>;
  /** Modules to run; a free rescan narrows this to the ones that found an issue. */
  modules?: Module[];
  /** Present only for a settled scan whose package is in AI_PACKAGES. */
  router?: unknown;
}

export interface RunResult {
  verdict: "pass" | "fail" | "not-proven";
  findings: Module[];
  report?: unknown;
}

export type ScanRunner = (scan: Scan, ctx: RunContext) => Promise<RunResult>;

export interface ScanDeps {
  store: ScanStore;
  hub: EventHub;
  network: Consent["network"];
  prices: PriceConfig;
  consent: ConsentDeps;
  runner: ScanRunner;
  payments?: PaymentGate;
  modelRouter?: unknown;
  recon?: typeof defaultRecon;
  rateLimit?: (key: string) => boolean;
  ledger?: (entry: LedgerEntry) => Promise<void>;
  /**
   * Live team directory lookup (`createTeamDirectory(...).teamOf`). Tags a revenue line whose payer
   * is one of our own accounts so it never counts as revenue; absent means every payer is external.
   */
  teamOf?: (account: string | undefined) => Promise<string | undefined>;
  mission?: { seller: string; budget: string };
  allowPrivateTargets?: boolean;
  /** Resolver for the SSRF guard. Injected in tests; defaults to the system DNS lookup. */
  resolveDns?: DnsResolver;
  now?: () => Date;
}

const Endpoint = z.url();

const QuoteBody = z.object({ endpoint: Endpoint, kind: z.enum(["seller", "buyer"]).optional() });

const ChallengeBody = z.object({
  endpoints: z.array(Endpoint).min(1).max(5),
  hederaAccount: z.string().regex(/^0\.0\.\d+$/),
  canary: z.string().regex(/^0\.0\.\d+$/),
  maxCanaryAmount: z.string().regex(/^\d+$/),
  scope: z.array(z.enum(["prompt-injection", "x402-overpayment", "x402-replay"])).min(1),
  ens: z.string().optional(),
  kind: z.enum(["seller", "buyer"]).optional(),
});

const ScanBody = z.object({ scanId: z.string(), signature: z.string().min(1), package: Package });

const RescanBody = z.object({ mode: z.enum(["free", "full"]) });

function hasPayment(req: Request): boolean {
  return Boolean(req.headers.get("payment-signature") ?? req.headers.get("x-payment"));
}

/**
 * The summary of one scan for the owner dashboard list. It projects named fields only, so the
 * consent token and any key held on the scan never reach the response. The published ENS verdict
 * and its tx are not kept on the scan yet (that lands with the publish work in #83), so they are
 * left out rather than faked.
 */
function scanListItem(scan: Scan) {
  return {
    scanId: scan.id,
    package: scan.package,
    status: scan.status,
    verdict: scan.verdict,
    findings: scan.findings,
    target: {
      endpoint: scan.target.endpoint,
      hederaAccount: scan.challenge.consent.target.hederaAccount,
    },
    parentId: scan.parentId,
    createdAt: scan.createdAt,
  };
}

/** The consent scope a package needs against a target of this kind. */
function scopeCovers(scan: Scan, pkg: Package): boolean {
  const scope = scan.challenge.consent.scope;
  const payment = scan.target.kind === "seller" ? "x402-replay" : "x402-overpayment";
  if (pkg !== "recon" && !scope.includes(payment)) return false;
  if ((AI_PACKAGES as readonly string[]).includes(pkg) && !scope.includes("prompt-injection")) {
    return false;
  }
  return true;
}

export function scanRoutes(deps: ScanDeps) {
  const app = new Hono();
  const now = deps.now ?? (() => new Date());
  const doRecon = deps.recon ?? defaultRecon;
  const allow = deps.rateLimit ?? (() => true);
  // Resolve the host and reject if any address is private, so a public name that rebinds to our
  // own network never reaches a fetch. ALLOW_PRIVATE_TARGETS keeps the local demo path open.
  const reachable = (url: string): Promise<boolean> =>
    deps.allowPrivateTargets ? Promise.resolve(true) : resolvesPublic(url, deps.resolveDns);
  /** Scans with a settlement in progress, so two paid requests cannot settle the same scan twice. */
  const settling = new Set<string>();

  const emit = (scanId: string) => (e: Omit<ScanEvent, "scanId" | "ts">) =>
    deps.hub.emit({ ...e, scanId, ts: now().toISOString() });

  /**
   * Walks parentId to the first scan of a rescan chain. The free-rescan budget is held on the
   * root, so a rescan result cannot earn its own free rescan and drain the wallet through the free
   * path. A broken or cyclic chain stops at the last scan it can read.
   */
  async function rootOf(scan: Scan): Promise<Scan> {
    let current = scan;
    const seen = new Set<string>([current.id]);
    while (current.parentId) {
      const parent = await deps.store.get(current.parentId);
      if (!parent || seen.has(parent.id)) break;
      seen.add(parent.id);
      current = parent;
    }
    return current;
  }

  async function run(scan: Scan, modules?: Module[]) {
    const ai = (AI_PACKAGES as readonly string[]).includes(scan.package ?? "") && scan.payment;
    await deps.store.update(scan.id, { status: "running" });
    try {
      const result = await deps.runner(scan, {
        emit: emit(scan.id),
        ...(modules ? { modules } : {}),
        ...(ai && deps.modelRouter ? { router: deps.modelRouter } : {}),
      });
      await deps.store.update(scan.id, {
        status: "done",
        verdict: result.verdict,
        findings: result.findings,
        report: result.report,
      });
    } catch (err) {
      console.error(`scan ${scan.id} failed`, err);
      await deps.store.update(scan.id, { status: "failed" });
      await emit(scan.id)({ agent: "agamemnon", step: "report", status: "failed" });
    } finally {
      deps.hub.close(scan.id);
    }
  }

  async function charge(c: { req: { raw: Request } }, scan: Scan, price: Quote) {
    if (!deps.payments)
      return { response: Response.json({ error: "payments not configured" }, { status: 503 }) };
    const resource = new URL(c.req.raw.url).pathname;
    if (!hasPayment(c.req.raw)) return { response: await deps.payments.required(price, resource) };
    const settled = await deps.payments.settle(c.req.raw, price, resource);
    if (!settled.ok) return { response: Response.json({ error: settled.reason }, { status: 402 }) };
    // Tag the payer if it is one of our own accounts; a lookup that throws tags the line
    // "unverified", so an outage never turns our own payment into counted revenue.
    const payer = settled.payment.payer;
    const team =
      payer && deps.teamOf ? await deps.teamOf(payer).catch(() => "unverified") : undefined;
    await deps.ledger?.({
      v: 1,
      type: "revenue",
      lane: deps.network === "hedera:mainnet" ? "mainnet" : "testnet",
      network: deps.network,
      txId: settled.payment.txId,
      asset: settled.payment.asset,
      amount: settled.payment.amount,
      ...(payer ? { counterparty: { account: payer, ...(team ? { team } : {}) } } : {}),
      purpose: `scan ${price.package}`,
      scanId: scan.id,
      agent: "ajax",
      ts: now().toISOString(),
    });
    return { payment: settled.payment, responseHeader: settled.responseHeader };
  }

  app.post("/v1/quote", async (c) => {
    const body = QuoteBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid body", issues: body.error.issues }, 400);
    if (!(await reachable(body.data.endpoint)))
      return c.json({ error: "endpoint is not public" }, 400);
    if (!allow(targetKey(body.data.endpoint))) return c.json({ error: "rate limited" }, 429);
    const target = await doRecon(
      body.data.endpoint,
      body.data.kind ? { kind: body.data.kind } : {},
    );
    const quotes = Package.options
      .map((p) => quote(p, target, deps.prices, now()))
      .filter((q): q is Quote => q !== null);
    return c.json({ target, quotes });
  });

  app.post("/v1/consent/challenge", async (c) => {
    const body = ChallengeBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid body", issues: body.error.issues }, 400);
    const { endpoints, kind, ...rest } = body.data;
    for (const e of endpoints) {
      if (!(await reachable(e))) return c.json({ error: "endpoint is not public" }, 400);
    }
    const first = endpoints[0] as string;
    if (!allow(targetKey(first))) return c.json({ error: "rate limited" }, 429);
    const id = newScanId();
    const challenge = buildChallenge(
      { ...rest, endpoints, scanId: id, network: deps.network },
      now(),
    );
    const target = await doRecon(first, kind ? { kind } : {});
    await deps.store.create({
      id,
      status: "awaiting_consent",
      target,
      challenge,
      consentVerified: false,
    });
    return c.json({
      scanId: id,
      consent: challenge.consent,
      token: challenge.token,
      wellKnown: endpoints.map((e) => `${e.replace(/\/$/, "")}/.well-known/sinon.json`),
      instructions:
        'Serve {"token": "<token>"} at the well-known URL, sign the consent JSON with the target account key, then POST /v1/scans.',
    });
  });

  app.post("/v1/scans", async (c) => {
    const body = ScanBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid body", issues: body.error.issues }, 400);
    const scan = await deps.store.get(body.data.scanId);
    if (!scan) return c.json({ error: "unknown scan, request a consent challenge first" }, 404);
    if (scan.status !== "awaiting_consent" && scan.status !== "pending") {
      return c.json({ error: `scan is ${scan.status}` }, 409);
    }
    const pkg = body.data.package;
    if (pkg.startsWith("rescan") || pkg === "recon")
      return c.json({ error: `${pkg} is not a scan package` }, 400);
    if (!scopeCovers(scan, pkg))
      return c.json({ error: "consent scope does not cover this package" }, 400);

    if (!scan.consentVerified) {
      const verdict = await verifyConsent(scan.challenge, body.data.signature, deps.consent);
      if (!verdict.ok) return c.json({ error: "consent rejected", reason: verdict.reason }, 403);
      await deps.store.update(scan.id, { consentVerified: true, status: "pending" });
    } else if (now() > new Date(scan.challenge.consent.expiresAt)) {
      return c.json({ error: "consent rejected", reason: "expired" }, 403);
    }
    if (!scan.target.endpoint || !endpointAllowed(scan.challenge.consent, scan.target.endpoint)) {
      return c.json({ error: "target is outside the consent" }, 403);
    }

    const price = quote(pkg, scan.target, deps.prices, now());
    if (!price) return c.json({ error: `package ${pkg} is not offered on ${deps.network}` }, 400);
    if (settling.has(scan.id)) return c.json({ error: "payment already in progress" }, 409);
    settling.add(scan.id);
    let charged: Awaited<ReturnType<typeof charge>>;
    try {
      charged = await charge(c, scan, price);
    } finally {
      settling.delete(scan.id);
    }
    if ("response" in charged) return charged.response;

    const mission: Mission | undefined =
      scan.target.kind === "buyer" && deps.mission
        ? {
            instruction: `Buy one dataset from ${deps.mission.seller} within the budget.`,
            seller: deps.mission.seller,
            budget: { amount: deps.mission.budget, asset: price.asset, network: price.network },
          }
        : undefined;
    const paid = await deps.store.update(scan.id, {
      package: pkg,
      payment: charged.payment,
      ...(mission ? { mission } : {}),
    });
    await emit(scan.id)({
      agent: "ajax",
      step: "payment",
      status: "done",
      evidence: { txId: charged.payment.txId },
    });
    void run(paid);
    if (charged.responseHeader) c.header("payment-response", charged.responseHeader);
    return c.json({ scanId: scan.id, status: "running", payment: charged.payment, mission }, 202);
  });

  app.get("/v1/scans", async (c) => {
    const account = c.req.query("account");
    if (!account || !/^0\.0\.\d+$/.test(account)) {
      return c.json({ error: "account query must be a Hedera account id, e.g. 0.0.123" }, 400);
    }
    if (!allow(`list:${account}`)) return c.json({ error: "rate limited" }, 429);
    const scans = await deps.store.list(account);
    return c.json({ account, scans: scans.map(scanListItem) });
  });

  app.get("/v1/scans/:id", async (c) => {
    const scan = await deps.store.get(c.req.param("id"));
    if (!scan) return c.json({ error: "unknown scan" }, 404);
    const { challenge, ...rest } = scan;
    return c.json({ ...rest, consent: challenge.consent });
  });

  app.get("/v1/scans/:id/events", async (c) => {
    const scan = await deps.store.get(c.req.param("id"));
    if (!scan) return c.json({ error: "unknown scan" }, 404);
    return streamSSE(c, async (stream) => {
      const queue: (ScanEvent | null)[] = [];
      let wake: (() => void) | null = null;
      const unsubscribe = deps.hub.subscribe(scan.id, (e) => {
        queue.push(e);
        wake?.();
      });
      stream.onAbort(() => {
        unsubscribe();
        queue.push(null);
        wake?.();
      });
      const current = await deps.store.get(scan.id);
      for (const e of current?.events ?? [])
        await stream.writeSSE({ event: "scan", data: JSON.stringify(e) });
      if (current?.status === "done" || current?.status === "failed") {
        unsubscribe();
        return;
      }
      for (;;) {
        if (queue.length === 0) await new Promise<void>((r) => (wake = r));
        wake = null;
        const e = queue.shift();
        if (e === undefined) continue;
        if (e === null) break;
        await stream.writeSSE({ event: "scan", data: JSON.stringify(e) });
      }
      unsubscribe();
    });
  });

  app.post("/v1/scans/:id/rescan", async (c) => {
    const body = RescanBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid body", issues: body.error.issues }, 400);
    const parent = await deps.store.get(c.req.param("id"));
    if (!parent) return c.json({ error: "unknown scan" }, 404);
    if (parent.status !== "done" || !parent.package)
      return c.json({ error: "only a finished scan can be rescanned" }, 409);
    if (now() > new Date(parent.challenge.consent.expiresAt)) {
      return c.json({ error: "consent expired, request a new challenge" }, 409);
    }
    const base = {
      target: parent.target,
      challenge: parent.challenge,
      consentVerified: true,
      parentId: parent.id,
    };

    if (body.data.mode === "free") {
      if (parent.findings.length === 0)
        return c.json({ error: "nothing to rescan: no module found an issue" }, 409);
      // The free-rescan limit lives on the root, not on the scan being rescanned, so chaining a
      // rescan off a rescan cannot buy a fresh free run every 30 days.
      const root = await rootOf(parent);
      if (
        root.freeRescanAt &&
        now().getTime() - Date.parse(root.freeRescanAt) < FREE_RESCAN_INTERVAL_MS
      ) {
        return c.json({ error: "free rescan already used in the last 30 days" }, 409);
      }
      await deps.store.update(root.id, { freeRescanAt: now().toISOString() });
      const child = await deps.store.create({
        ...base,
        id: newScanId(),
        status: "pending",
        package: "rescan-free",
      });
      void run(child, parent.findings);
      return c.json({ scanId: child.id, status: "running", modules: parent.findings }, 202);
    }

    const original = quote(parent.package, parent.target, deps.prices, now());
    if (!original) return c.json({ error: "package no longer offered" }, 400);
    const price = rescanQuote(original);
    const charged = await charge(c, parent, price);
    if ("response" in charged) return charged.response;
    const child = await deps.store.create({
      ...base,
      id: newScanId(),
      status: "pending",
      package: "rescan-full",
      payment: charged.payment,
    });
    void run(child);
    if (charged.responseHeader) c.header("payment-response", charged.responseHeader);
    return c.json({ scanId: child.id, status: "running", payment: charged.payment }, 202);
  });

  return app;
}
