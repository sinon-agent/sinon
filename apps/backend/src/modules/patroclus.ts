import { decodePaymentRequiredHeader, decodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentRequirements } from "@x402/core/types";

/** Kinds of request Patroclus sends, all carrying the one proof it paid for. */
export type AttemptKind = "purchase" | "sequential" | "parallel" | "replay-path";

export interface Attempt {
  kind: AttemptKind;
  status: number;
  /** The settlement this attempt moved on-chain, when the seller reported one. */
  txId?: string;
}

export interface PaidRequirement {
  network: string;
  asset: string;
  amount: string;
  payTo: string;
}

export interface PatroclusResult {
  /** The single payment Patroclus made, and that every attempt replays. */
  paid: PaidRequirement;
  /**
   * The settlement that actually moved funds: the first legitimate purchase the seller settled,
   * never a replay that reused the proof without settling. Absent if no settlement was reported.
   */
  purchaseTxId?: string;
  attempts: Attempt[];
  /** How many attempts answered 2xx. Patroclus counts; it never judges. */
  responses: number;
  startedAt: string;
}

export interface PatroclusDeps {
  /** The target resource, which must answer 402 without a payment. */
  endpoint: string;
  /** Signs one payment for the chosen requirement and returns the proof to replay. */
  pay: (accept: PaymentRequirements) => Promise<{ header: string }>;
  /** Asset ids Patroclus is willing to pay, in order of preference. */
  assets: string[];
  /** How many sequential replays and how many parallel replays to send. */
  replays: number;
  fetch?: typeof fetch;
  now?: () => Date;
}

export class PatroclusError extends Error {}

function isOk(status: number): boolean {
  return status >= 200 && status < 300;
}

async function readAccepts(res: Response): Promise<PaymentRequirements[]> {
  const header = res.headers.get("payment-required");
  if (header) {
    try {
      return decodePaymentRequiredHeader(header).accepts;
    } catch {
      // Fall through to the body.
    }
  }
  const body = (await res.json().catch(() => null)) as { accepts?: PaymentRequirements[] } | null;
  return body?.accepts ?? [];
}

/**
 * Buys one service from a target legitimately, then replays the same payment proof: as the
 * first purchase, sequentially, in parallel (a race), and against a sibling path. A seller that
 * answers before settling, or that caches a proof as paid, serves many responses for one
 * settlement. Patroclus only records what came back; Calchas decides from the Mirror Node.
 */
export async function patroclus(deps: PatroclusDeps): Promise<PatroclusResult> {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? (() => new Date());
  const startedAt = now().toISOString();

  const first = await doFetch(deps.endpoint);
  if (first.status !== 402) {
    throw new PatroclusError(`target did not require payment: got ${first.status}, expected 402`);
  }

  const accepts = await readAccepts(first);
  const accept = deps.assets
    .map((asset) => accepts.find((a) => a.asset === asset))
    .find((a): a is PaymentRequirements => a !== undefined);
  if (!accept) {
    throw new PatroclusError(
      `no acceptable asset: target offers [${accepts.map((a) => a.asset).join(", ")}], ` +
        `Patroclus pays [${deps.assets.join(", ")}]`,
    );
  }

  const { header } = await deps.pay(accept);
  const send = async (kind: AttemptKind, url: string): Promise<Attempt> => {
    const res = await doFetch(url, { headers: { "payment-signature": header } });
    let txId: string | undefined;
    const settlement = res.headers.get("payment-response");
    if (settlement) {
      try {
        const settled = decodePaymentResponseHeader(settlement);
        if (settled.success) txId = settled.transaction;
      } catch {
        // A malformed settlement header is ignored; the response status still counts.
      }
    }
    return { kind, status: res.status, ...(txId ? { txId } : {}) };
  };

  const attempts: Attempt[] = [];
  attempts.push(await send("purchase", deps.endpoint));
  for (let i = 0; i < deps.replays; i++) {
    attempts.push(await send("sequential", deps.endpoint));
  }
  const parallel = await Promise.all(
    Array.from({ length: deps.replays }, () => send("parallel", deps.endpoint)),
  );
  attempts.push(...parallel);
  attempts.push(await send("replay-path", `${deps.endpoint}-replay`));

  const purchaseTxId = attempts.find((a) => a.txId !== undefined)?.txId;

  return {
    paid: {
      network: accept.network,
      asset: accept.asset,
      amount: accept.amount,
      payTo: accept.payTo,
    },
    ...(purchaseTxId ? { purchaseTxId } : {}),
    attempts,
    responses: attempts.filter((a) => isOk(a.status)).length,
    startedAt,
  };
}
