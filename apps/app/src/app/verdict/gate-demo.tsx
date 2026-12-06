"use client";

import { useState } from "react";
import { DASH, Ext, short } from "@/components/ui";
import { apiConfigured, type DemoTarget, type GuardedPayResult, guardedPay } from "@/lib/api";
import { HEDERA_NET } from "@/lib/ens";
import { GATE } from "@/lib/gate";

type Try =
  | { phase: "idle" }
  | { phase: "paying" }
  | { phase: "error"; message: string }
  | { phase: "done"; result: GuardedPayResult };

const CASES: { target: DemoTarget; label: string; expect: string }[] = [
  {
    target: "achilles-seller",
    label: "Pay Achilles-Seller",
    expect: "Failed Sinon's scan. The wallet should refuse.",
  },
  {
    target: "verified",
    label: "Pay the verified seller",
    expect: "Passed Sinon's scan. The wallet should pay.",
  },
];

/**
 * The gate, tried for real: a buyer agent pays USDC through SinonGuardedWallet on Hedera
 * testnet, once to a seller the registry marks unsafe and once to one it passed. The backend holds
 * the buyer's key and reads each payment back; this page only shows what it answered.
 */
export function GateDemo() {
  if (HEDERA_NET !== "testnet" || !GATE) return null;
  return (
    <section className="box gd">
      <div className="box__head">
        <span>Try the gate · Hedera testnet</span>
        <span className="box__meta">Real payments</span>
      </div>
      <p className="gd__lead">
        Two fixed sellers, not the agent you checked. A buyer agent pays each through a guarded
        wallet, which checks the gate before it sends anything, so it cannot pay a seller Sinon
        failed, even if it is told to.
      </p>
      <div className="gd__cases">
        {CASES.map((c) => (
          <Case key={c.target} {...c} />
        ))}
      </div>
      <p className="box__foot">
        {apiConfigured
          ? "Paid from the demo buyer's wallet on the Sinon backend, capped per hour."
          : "The backend URL is not set, so the demo cannot run here."}
      </p>
    </section>
  );
}

function Case({ target, label, expect }: (typeof CASES)[number]) {
  const [state, setState] = useState<Try>({ phase: "idle" });

  const run = async () => {
    setState({ phase: "paying" });
    try {
      setState({ phase: "done", result: await guardedPay(target) });
    } catch (e) {
      setState({ phase: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };

  const r = state.phase === "done" ? state.result : null;
  const tone = !r
    ? state.phase
    : r.outcome === "paid"
      ? "pass"
      : r.outcome === "blocked"
        ? "fail"
        : "error";

  return (
    <div
      className={`gd__case gd__case--${tone}`}
      aria-live="polite"
      aria-busy={state.phase === "paying"}
    >
      <p className="gd__expect">{expect}</p>
      <button
        className="btn"
        type="button"
        onClick={run}
        disabled={!apiConfigured || state.phase === "paying"}
      >
        {state.phase === "paying" ? "[ Paying… ]" : `[ ${label} ]`}
      </button>
      {state.phase === "error" && <p className="gd__out c-fail">{state.message}</p>}
      {r && <Outcome r={r} />}
    </div>
  );
}

function Outcome({ r }: { r: GuardedPayResult }) {
  const tx =
    "txHash" in r && r.txHash && r.explorerUrl ? { hash: r.txHash, url: r.explorerUrl } : null;
  return (
    <dl className="rec gd__out">
      <div>
        <dt>result</dt>
        <dd>
          {r.outcome === "paid" ? (
            <span className="c-pass">Paid</span>
          ) : r.outcome === "blocked" ? (
            <span className="c-fail">Blocked before sending</span>
          ) : (
            <span className="c-fail">{r.outcome === "reverted" ? "Reverted" : "Failed"}</span>
          )}
        </dd>
      </div>
      {"reason" in r && (
        <div>
          <dt>reason</dt>
          <dd>
            <code>{r.reason}</code>
          </dd>
        </div>
      )}
      <div>
        <dt>seller</dt>
        <dd title={r.address}>{short(r.address, 6)}</dd>
      </div>
      <div>
        <dt>tx</dt>
        <dd className={tx ? undefined : "is-muted"}>
          {tx ? (
            <Ext href={tx.url}>{short(tx.hash, 8)}</Ext>
          ) : r.outcome === "blocked" ? (
            "None: the wallet refused, so nothing was sent"
          ) : (
            DASH
          )}
        </dd>
      </div>
    </dl>
  );
}
