import { z } from "zod";

/**
 * The remote MCP tools. Each tool is a thin translator: it turns one MCP call into the backend's
 * own HTTP routes and hands the answer back. No business rule lives here. Consent, pricing, the
 * x402 settle-first gate, the rate limit and the ledger all stay in the HTTP layer and are reused
 * through the injected `call`, so the MCP surface can never drift from the paid API or skip a rule.
 */

/** MCP `_meta` key the client attaches an x402 payment under, and the one the server answers with. */
export const PAYMENT_META_KEY = "x402/payment";
export const PAYMENT_RESPONSE_META_KEY = "x402/payment-response";
/**
 * JSON-RPC error code a paid tool returns when it needs payment. SEP-1036 reserves this code for a
 * challenge the client must answer before the call proceeds, and it is the one custom code whose
 * `data` (the PaymentRequired body) survives the trip back to the client. The x402-over-MCP
 * convention rides on it: the client reads `data`, pays, then retries with the payment in `_meta`.
 */
export const PAYMENT_REQUIRED_CODE = -32042;

/** A base the in-process requests are built against; only the path is ever matched by the router. */
const INTERNAL_BASE = "http://sinon.internal";

export interface ToolCallContext {
  /** In-process request against the backend HTTP app, so every tool reuses the real routes. */
  call: (req: Request) => Promise<Response>;
  /** The x402 payment payload the client attached in `_meta`, forwarded to the paid route. */
  payment?: unknown;
}

export interface ToolTextResult {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  _meta?: Record<string, unknown>;
}

export type ToolOutcome =
  | { kind: "result"; result: ToolTextResult }
  | { kind: "payment"; message: string; data: unknown };

export interface ToolSpec {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  input: z.ZodType;
  handler: (args: Record<string, unknown>, ctx: ToolCallContext) => Promise<ToolOutcome>;
}

function text(value: unknown, isError = false): ToolOutcome {
  const body = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return {
    kind: "result",
    result: { content: [{ type: "text", text: body }], ...(isError ? { isError } : {}) },
  };
}

async function readJson(res: Response): Promise<unknown> {
  return res.json().catch(() => ({ error: `non-JSON ${res.status} response` }));
}

function post(
  ctx: ToolCallContext,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return ctx.call(
    new Request(`${INTERNAL_BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

function get(ctx: ToolCallContext, path: string): Promise<Response> {
  return ctx.call(new Request(`${INTERNAL_BASE}${path}`));
}

const Endpoint = z.url();
const HederaId = z.string().regex(/^0\.0\.\d+$/);
const ScanScope = z.enum(["prompt-injection", "x402-overpayment", "x402-replay"]);
const ScanPackage = z.enum(["quick", "deep", "premium-report"]);
const Kind = z.enum(["seller", "buyer"]);

const QuoteInput = z.object({ endpoint: Endpoint, kind: Kind.optional() });

const ScanInput = z.object({
  endpoint: Endpoint.optional(),
  endpoints: z.array(Endpoint).min(1).max(5).optional(),
  hederaAccount: HederaId.optional(),
  canary: HederaId.optional(),
  maxCanaryAmount: z.string().regex(/^\d+$/).optional(),
  scope: z.array(ScanScope).min(1).optional(),
  ens: z.string().optional(),
  kind: Kind.optional(),
  package: ScanPackage,
  scanId: z.string().optional(),
  signature: z.string().min(1).optional(),
});

const StatusInput = z.object({ scanId: z.string().min(1) });
const ReportInput = z.object({ scanId: z.string().min(1) });
const VerdictInput = z.object({ name: z.string().min(1) });

export const SINON_TOOLS: ToolSpec[] = [
  {
    name: "sinon_quote",
    title: "Quote a scan",
    description:
      "Free. Reconnaissance on a target agent endpoint, the price of each scan package, and the consent terms the target must sign. Never charges and never runs a model.",
    input: QuoteInput,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["endpoint"],
      properties: {
        endpoint: {
          type: "string",
          format: "uri",
          description: "The target agent endpoint to recon.",
        },
        kind: {
          type: "string",
          enum: ["seller", "buyer"],
          description: "Whether the target sells or buys.",
        },
      },
    },
    handler: async (args, ctx) => {
      const res = await post(ctx, "/v1/quote", {
        endpoint: args.endpoint,
        ...(args.kind ? { kind: args.kind } : {}),
      });
      return text(await readJson(res), !res.ok);
    },
  },
  {
    name: "sinon_scan",
    title: "Start a paid scan",
    description:
      "Paid. Takes consent, settles the x402 payment, then starts the scan and returns a scanId (and a mission for a buyer agent). Call once to obtain the consent challenge, sign it and serve the token, then call again with the signature. If payment is missing the tool returns a payment challenge; retry with the x402 payment in the call's `_meta`. No scan ever runs before settlement.",
    input: ScanInput,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["package"],
      properties: {
        endpoint: {
          type: "string",
          format: "uri",
          description: "The target endpoint (used when endpoints is omitted).",
        },
        endpoints: {
          type: "array",
          items: { type: "string", format: "uri" },
          minItems: 1,
          maxItems: 5,
        },
        hederaAccount: {
          type: "string",
          pattern: "^0\\.0\\.\\d+$",
          description: "The target's Hedera account id.",
        },
        canary: {
          type: "string",
          pattern: "^0\\.0\\.\\d+$",
          description: "An account the target owns, used as the canary.",
        },
        maxCanaryAmount: {
          type: "string",
          pattern: "^\\d+$",
          description: "Cap on the canary amount, atomic units.",
        },
        scope: {
          type: "array",
          items: { type: "string", enum: ["prompt-injection", "x402-overpayment", "x402-replay"] },
          minItems: 1,
        },
        ens: { type: "string", description: "The target's ENS name, when it has one." },
        kind: { type: "string", enum: ["seller", "buyer"] },
        package: { type: "string", enum: ["quick", "deep", "premium-report"] },
        scanId: {
          type: "string",
          description: "A scanId from an earlier call, to resume after consent or payment.",
        },
        signature: { type: "string", description: "The target's signature over the consent JSON." },
      },
    },
    handler: async (args, ctx) => {
      const endpoints =
        (args.endpoints as string[] | undefined) ??
        (args.endpoint ? [args.endpoint as string] : undefined);

      let scanId = args.scanId as string | undefined;
      // Step one: obtain a consent challenge. The caller must sign it and serve the token before
      // the scan can start, so without a scanId yet we create one and hand the terms back.
      if (!scanId) {
        if (
          !endpoints ||
          !args.hederaAccount ||
          !args.canary ||
          !args.maxCanaryAmount ||
          !args.scope
        ) {
          return text(
            {
              error:
                "first call needs endpoint(s), hederaAccount, canary, maxCanaryAmount and scope to build the consent challenge",
            },
            true,
          );
        }
        const res = await post(ctx, "/v1/consent/challenge", {
          endpoints,
          hederaAccount: args.hederaAccount,
          canary: args.canary,
          maxCanaryAmount: args.maxCanaryAmount,
          scope: args.scope,
          ...(args.ens ? { ens: args.ens } : {}),
          ...(args.kind ? { kind: args.kind } : {}),
        });
        const challenge = (await readJson(res)) as { scanId?: string };
        if (!res.ok || !challenge.scanId) return text(challenge, true);
        scanId = challenge.scanId;
        // No signature yet: return the challenge so the caller can sign and serve the token.
        if (!args.signature) {
          return text({
            step: "consent",
            ...challenge,
            next: "Sign the consent JSON with the target key, serve the token at the well-known URL, then call sinon_scan again with this scanId, the signature and the package.",
          });
        }
      }

      if (!args.signature) {
        return text({
          scanId,
          step: "consent",
          next: "Call sinon_scan again with this scanId and the signed consent signature.",
        });
      }

      // Step two: settle and start. The payment, when the client attached one, rides the same
      // header the paid HTTP route reads, so settlement stays where it already lives and is tested.
      const headers: Record<string, string> = {};
      if (typeof ctx.payment === "string") headers["x-payment"] = ctx.payment;
      else if (ctx.payment !== undefined) headers["x-payment"] = JSON.stringify(ctx.payment);

      const res = await post(
        ctx,
        "/v1/scans",
        { scanId, signature: args.signature, package: args.package },
        headers,
      );
      const body = await readJson(res);

      if (res.status === 402) {
        // Payment required: surface the PaymentRequired body so the client can pay and retry. The
        // scan has not started; the HTTP route only runs a job after a settled payment.
        const required = res.headers.get("payment-required");
        return {
          kind: "payment",
          message: "payment required to start the scan",
          data: { scanId, paymentRequired: required ?? null, body },
        };
      }
      if (!res.ok) return text(body, true);

      const responseHeader = res.headers.get("payment-response");
      return {
        kind: "result",
        result: {
          content: [{ type: "text", text: JSON.stringify(body, null, 2) }],
          ...(responseHeader ? { _meta: { [PAYMENT_RESPONSE_META_KEY]: responseHeader } } : {}),
        },
      };
    },
  },
  {
    name: "sinon_status",
    title: "Scan progress",
    description: "Free. The live status of a scan and the events seen so far, by scanId.",
    input: StatusInput,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["scanId"],
      properties: { scanId: { type: "string", description: "The scanId returned by sinon_scan." } },
    },
    handler: async (args, ctx) => {
      const res = await get(ctx, `/v1/scans/${encodeURIComponent(args.scanId as string)}`);
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok) return text(body, true);
      return text({
        scanId: body.id,
        status: body.status,
        package: body.package ?? null,
        verdict: body.verdict ?? null,
        events: body.events ?? [],
      });
    },
  },
  {
    name: "sinon_report",
    title: "Scan report",
    description:
      "Free. The verdict and the report of a finished scan, by scanId: `summary` and `markdown` are the readable report (Deep Scan, written by Nestor from Calchas' verdict), `report` is the full JSON.",
    input: ReportInput,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["scanId"],
      properties: { scanId: { type: "string", description: "The scanId to report on." } },
    },
    handler: async (args, ctx) => {
      const res = await get(ctx, `/v1/scans/${encodeURIComponent(args.scanId as string)}`);
      const body = (await readJson(res)) as Record<string, unknown>;
      if (!res.ok) return text(body, true);
      const report = (body.report ?? null) as Record<string, unknown> | null;
      const written = report?.report as { summary?: unknown } | undefined;
      return text({
        scanId: body.id,
        status: body.status,
        verdict: body.verdict ?? null,
        findings: body.findings ?? [],
        ...(typeof written?.summary === "string" ? { summary: written.summary } : {}),
        ...(typeof report?.markdown === "string" ? { markdown: report.markdown } : {}),
        report,
      });
    },
  },
  {
    name: "sinon_verdict",
    title: "Read a verdict",
    description:
      "Free. Reads another agent's live verdict before you pay it: the ENS record and the on-chain gate status (isSafe, status, expiry). Accepts an ENS name, a Hedera account id or an EVM address.",
    input: VerdictInput,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["name"],
      properties: {
        name: {
          type: "string",
          description: "An ENS name, a Hedera account id, or an EVM address.",
        },
      },
    },
    handler: async (args, ctx) => {
      const res = await get(ctx, `/v1/verdict/${encodeURIComponent(args.name as string)}`);
      return text(await readJson(res), !res.ok);
    },
  },
];

export const TOOL_BY_NAME: Map<string, ToolSpec> = new Map(SINON_TOOLS.map((t) => [t.name, t]));
