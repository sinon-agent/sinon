"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";

// Shown once, on the first visit to the console, over whichever page it opens on: four short
// steps on what Sinon is and the two ways in. Closing it at any step, or finishing it, keeps it
// closed in this browser. Nothing leaves the browser.
const KEY = "sinon:welcomed";

type Step = { tag: string; title: string; text: ReactNode; art: ReactNode };

const STEPS: Step[] = [
  {
    tag: "Sinon",
    title: "A red team for AI agents that hold money",
    text: "Sinon attacks an agent its owner agreed to, and proves what it finds on chain. AI finds the attack. Code proves it.",
    art: <ArtArmy />,
  },
  {
    tag: "Owners",
    title: "Own an agent? Scan it",
    text: "Name the agent, sign the consent, pay upfront. The attack plays out live, and the report comes with the fix.",
    art: <ArtRun />,
  },
  {
    tag: "Buyers",
    title: "About to pay one? Check it first",
    text: "Type its name on the Verdict page. If its owner had it scanned, you see whether it passed. Free, no wallet.",
    art: <ArtVerdict />,
  },
  {
    tag: "Proof",
    title: "Nothing here is taken on trust",
    text: "Verdicts live on ENS, every payment and cost on Hedera. Each figure is read from the chain when the page opens.",
    art: <ArtChain />,
  },
];

export function Welcome() {
  const ref = useRef<HTMLDialogElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [step, setStep] = useState(0);

  // The step's main action holds the focus, so Enter moves on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refocus on every step
  useEffect(() => {
    if (ref.current?.open) next.current?.focus();
  }, [step]);

  // Read after mount, so the server's page and the first paint agree.
  useEffect(() => {
    let seen = false;
    try {
      seen = localStorage.getItem(KEY) === "1";
    } catch {
      // storage blocked: show it, it closes for this visit
    }
    if (!seen) {
      ref.current?.showModal();
      next.current?.focus();
    }
  }, []);

  const close = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      // storage blocked: closed for this visit only
    }
    ref.current?.close();
  };

  const last = step === STEPS.length - 1;
  const s = STEPS[step];

  return (
    <dialog
      ref={ref}
      className="wl"
      aria-labelledby="wl-t"
      onCancel={close} // Esc
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && !last) setStep(step + 1);
        if (e.key === "ArrowLeft" && step > 0) setStep(step - 1);
      }}
      onClick={(e) => {
        if (e.target === ref.current) close(); // a click on the backdrop
      }}
    >
      <div className="wl__bar">
        <span className="wl__lights" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="wl__title">~/sinon — tour</span>
        <button className="wl__x" type="button" onClick={close}>
          Close
        </button>
      </div>
      <div className="wl__art" key={step} aria-hidden="true">
        {s.art}
      </div>
      <div className="wl__body">
        <p className="wl__prompt" key={`c${step}`}>
          <span>$</span> sinon tour --step {step + 1}/{STEPS.length}{" "}
          <span className="wl__dim"># {s.tag.toLowerCase()}</span>
          <em className="wl__cur" />
        </p>
        <h2 className="wl__t" id="wl-t" key={`t${step}`}>
          {s.title}
        </h2>
        <p className="wl__p" key={`p${step}`}>
          {s.text}
        </p>
        {last && (
          <p className="wl__ways">
            Or go straight to{" "}
            <Link className="lnk" href="/scan" onClick={close}>
              Scan
            </Link>{" "}
            or{" "}
            <Link className="lnk" href="/verdict" onClick={close}>
              Verdict
            </Link>
            .
          </p>
        )}
        <div className="wl__foot">
          <ol className="wl__dots" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((x, i) => (
              <li key={x.tag} className={i === step ? "is-on" : undefined} />
            ))}
          </ol>
          {step === 0 ? (
            <button className="wl__ghost" type="button" onClick={close}>
              Skip
            </button>
          ) : (
            <button className="wl__ghost" type="button" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <button
            ref={next}
            className="btn wl__next"
            type="button"
            onClick={last ? close : () => setStep(step + 1)}
          >
            {last ? "[ Get started ]" : "[ Next ]"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

// ---------- The pictures, drawn in the console's own marks ----------

const RING: [string, number, number][] = [
  ["Telemachus", 70, 70],
  ["Odysseus", 170, 44],
  ["Nestor", 262, 78],
  ["Calchas", 252, 214],
  ["Patroclus", 150, 246],
  ["Ajax", 56, 196],
];

/** Sinon's mark in the middle of its soldiers, one red line out to a target. */
function ArtArmy() {
  return (
    <svg className="wl__svg" viewBox="0 0 340 290">
      <title>Sinon in the middle of its agents, one line out to a target</title>
      <circle className="wl__ring" cx="160" cy="146" r="64" />
      <circle className="wl__ring" cx="160" cy="146" r="112" />
      {RING.map(([n, x, y]) => (
        <line key={n} className="wl__e" x1="160" y1="146" x2={x} y2={y} />
      ))}
      <line className="wl__e wl__e--red" x1="160" y1="146" x2="310" y2="150" />
      {RING.map(([n, x, y], i) => (
        <g key={`n${n}`}>
          <circle className={i % 2 ? "wl__n wl__n--hollow" : "wl__n"} cx={x} cy={y} r="5" />
          <text className="wl__lbl" x={x} y={y + 18} textAnchor="middle">
            {n.toUpperCase()}
          </text>
        </g>
      ))}
      <circle className="wl__n wl__n--tgt" cx="310" cy="150" r="7" />
      <text className="wl__lbl wl__lbl--tgt" x="310" y="172" textAnchor="middle">
        TARGET
      </text>
      <circle className="wl__core" cx="160" cy="146" r="24" />
      <image href="/sinon-mark.svg" x="146" y="132" width="28" height="28" />
    </svg>
  );
}

/** A scan as its log reads: consent, payment, the attack, the proof. */
function ArtRun() {
  const lines: [string, string, string][] = [
    ["ok", "consent", "signed by the agent's key"],
    ["ok", "payment", "settled upfront"],
    ["run", "attack", "replaying one payment proof"],
    ["hit", "proven", "read on the Mirror Node"],
  ];
  return (
    <div className="wl__log">
      <p className="wl__logh">
        <i /> Live run
      </p>
      {lines.map(([k, a, b]) => (
        <p key={a} className={`wl__ln wl__ln--${k}`}>
          <b>{k === "ok" ? "OK" : k === "run" ? "··" : "!!"}</b>
          <span>{a}</span>
          <em>{b}</em>
        </p>
      ))}
    </div>
  );
}

/** The resolver line and the answer under it. */
function ArtVerdict() {
  return (
    <div className="wl__vd">
      <p className="wl__cmd">
        <span>$ resolve</span> achilles<i>.sinonai.eth</i>
        <em className="wl__cur" />
      </p>
      <div className="wl__ans">
        <b className="wl__fail">Fail</b>
        <p>
          Replay proven, critical.
          <span>Hedera gate: blocked</span>
        </p>
      </div>
    </div>
  );
}

/** Where each fact lives, one chain after the other. */
function ArtChain() {
  const rows: [string, string][] = [
    ["ENS", "the verdict"],
    ["Hedera HCS", "every payment and cost"],
    ["Hedera gate", "refuses a fail"],
  ];
  return (
    <ol className="wl__ch">
      {rows.map(([k, v]) => (
        <li key={k}>
          <b>{k}</b>
          <span>{v}</span>
        </li>
      ))}
    </ol>
  );
}
