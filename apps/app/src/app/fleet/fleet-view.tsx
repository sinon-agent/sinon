"use client";

import Link from "next/link";
import { type KeyboardEvent, useState } from "react";
import { PARENT } from "@/lib/ens";
import { ATTACKS, KIND_LABEL, type Kind, SOLDIERS, type Soldier, STEPS } from "./army";
import { type FleetRow, identity, show, state, useSinon } from "./parts";
import "./fleet.css";

type Data = ReturnType<typeof useSinon>;
const at = (key: string) => SOLDIERS.find((s) => s.key === key) as Soldier;

export function FleetView() {
  const d = useSinon();
  const [pick, setPick] = useState("agamemnon");
  const rows = [...(d.own ?? []), ...(d.targets ?? [])];
  const row = (key: string) => rows.find((m) => m.label === key) ?? null;
  const count = (k: Kind) => SOLDIERS.filter((s) => s.kind === k).length;

  return (
    <div className="pg">
      <header className="ph">
        <h1 className="ph__t">
          Who writes the verdicts. <span className="ph__sub">Sinon, on ENS.</span>
        </h1>
        <p className="ph__p">
          Sinon has its own name, <code>{PARENT}</code>, and every agent that talks to the outside
          world has one under it. Everything here is read live from ENS, like every verdict.
        </p>
      </header>

      <p className="cnt">
        <span className="cnt__root">{PARENT}</span>
        <span>
          <i className="d d--lead" />
          {count("lead")} lead
        </span>
        <span>
          <i className="d d--llm" />
          {count("llm")} model
        </span>
        <span>
          <i className="d d--code" />
          {count("code")} code
        </span>
        <span>
          <i className="d d--target" />
          {count("target")} targets
        </span>
        <em>Verdicts and money: code only</em>
      </p>

      <section className="box army" aria-label="Sinon's agents">
        <div className="box__head">
          <span>Every soldier has a name</span>
          <span className="box__meta">
            <i />
            {state(d.fleet) ?? "Live · Sepolia"}
          </span>
        </div>
        <div className="army__grid">
          <div className="army__map">
            <Graph pick={pick} onPick={setPick} />
            <p className="army__key">
              <span>
                <i className="d d--llm" />
                Model
              </span>
              <span>
                <i className="d d--code" />
                Code
              </span>
              <span>
                <i className="d d--target" />
                Target
              </span>
              <span className="army__hint">Pick a name</span>
            </p>
          </div>
          <Dossier s={at(pick)} m={row(pick)} fleet={d.fleet} />
        </div>
      </section>

      <Steps pick={pick} onPick={setPick} />
      <Terminal d={d} />
    </div>
  );
}

function Graph({ pick, onPick }: { pick: string; onPick: (k: string) => void }) {
  const lead = at("agamemnon");
  const on = at(pick);
  const key = (k: string) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onPick(k);
    }
  };
  return (
    <svg className="map" viewBox="-14 0 500 300">
      <title>Sinon's line-up: Agamemnon in the middle, the demo targets on the right</title>
      {SOLDIERS.filter((s) => s.kind !== "target" && s.kind !== "lead").map((s) => (
        <line key={s.key} className="map__e" x1={lead.x} y1={lead.y} x2={s.x} y2={s.y} />
      ))}
      {ATTACKS.map(([a, b]) => (
        <line
          key={a + b}
          className="map__e map__e--red"
          x1={at(a).x}
          y1={at(a).y}
          x2={at(b).x}
          y2={at(b).y}
        />
      ))}
      {SOLDIERS.map((s) => (
        // biome-ignore lint/a11y/useSemanticElements: an SVG node cannot be a <button>
        <g
          key={s.key}
          className={`map__n map__n--${s.kind}${pick === s.key ? " is-on" : ""}`}
          role="button"
          tabIndex={0}
          aria-pressed={pick === s.key}
          aria-label={`${s.name}, ${KIND_LABEL[s.kind]}`}
          onClick={() => onPick(s.key)}
          onKeyDown={key(s.key)}
        >
          <circle className="map__hit" cx={s.x} cy={s.y} r="16" />
          <circle cx={s.x} cy={s.y} r={s.kind === "lead" ? 8 : 5.5} />
          <text x={s.tx ?? s.x} y={s.ty}>
            {s.name}
          </text>
        </g>
      ))}
      {/* Brackets locked on the picked soldier. */}
      <g className="map__lock" style={{ transform: `translate(${on.x}px, ${on.y}px)` }}>
        <path d="M-12 -7 V-12 H-7 M7 -12 H12 V-7 M12 7 V12 H7 M-7 12 H-12 V7" />
      </g>
    </svg>
  );
}

function Dossier({ s, m, fleet }: { s: Soldier; m: FleetRow | null; fleet: Data["fleet"] }) {
  const ens = !s.role;
  const waiting = state(fleet);
  const role = s.role ?? m?.description ?? null;
  return (
    <aside className="dos" data-kind={s.kind} aria-live="polite">
      <div className="dos__head">
        <span>Subject</span>
        <span className="dos__k">{KIND_LABEL[s.kind]}</span>
      </div>
      <div className="dos__body" key={s.key}>
        <p className="dos__name">{s.name}</p>
        <p className={`dos__sub${ens ? "" : " is-muted"}`}>
          {ens ? `${s.key}.${PARENT}` : "Internal · no ENS name"}
        </p>
        <p className={`dos__role${role ? "" : " is-muted"}`}>
          {role ?? (waiting ? `${waiting}…` : "No description record yet")}
        </p>
        {ens ? (
          <dl className="dos__rec">
            <div>
              <dt>sinon:kind</dt>
              <dd>{waiting ?? show(m?.kindRecord)}</dd>
            </div>
            <div>
              <dt>parent</dt>
              <dd>{PARENT}</dd>
            </div>
          </dl>
        ) : (
          <p className="dos__note">Runs inside Sinon as plain code. Nothing to resolve on ENS.</p>
        )}
        {s.kind === "target" && (
          <Link className="btn dos__go" href={`/verdict?name=${s.key}`}>
            [ Check its verdict ]
          </Link>
        )}
      </div>
    </aside>
  );
}

function Steps({ pick, onPick }: { pick: string; onPick: (k: string) => void }) {
  return (
    <section className="box" aria-label="How a verdict is written">
      <div className="box__head">
        <span>How a verdict is written</span>
        <span className="box__meta">Led by Agamemnon</span>
      </div>
      <ol className="stp">
        {STEPS.map((st, i) => (
          <li key={st.stage} className={st.who.includes("calchas") ? "is-key" : undefined}>
            <span className="stp__i">{String(i + 1).padStart(2, "0")}</span>
            <span className="stp__s">{st.stage}</span>
            <span className="stp__who">
              {st.who.map((k) => {
                const s = at(k);
                return (
                  <button
                    key={k}
                    type="button"
                    className={`chip chip--${s.kind}`}
                    aria-pressed={pick === k}
                    onClick={() => onPick(k)}
                  >
                    <i />
                    {s.name}
                  </button>
                );
              })}
            </span>
          </li>
        ))}
        <li className="is-end">
          <span className="stp__i">→</span>
          <span className="stp__s">Published</span>
          <span className="stp__out">
            <code>&lt;name&gt;.{PARENT}</code>
            <Link className="lnk" href="/verdict">
              Check an agent
            </Link>
          </span>
        </li>
      </ol>
    </section>
  );
}

function Terminal({ d }: { d: Data }) {
  return (
    <section className="box tm" aria-label={`${PARENT} records`}>
      <div className="box__head">
        <span>~/sinon · ens</span>
        <span className="box__meta">{state(d.profile) ?? "Read live"}</span>
      </div>
      <div className="tm__body">
        <p className="tm__cmd">
          <b>$</b> ens resolve {PARENT}
        </p>
        <dl className="tm__kv">
          {identity(d.p).map(([k, v]) => (
            <div key={k}>
              <dt>{k.toLowerCase().replace(/ /g, "-")}</dt>
              <dd>{state(d.profile) ?? show(v)}</dd>
            </div>
          ))}
        </dl>
        {d.p?.context && (
          <details className="tm__ctx">
            <summary>
              <b>$</b> ens text {PARENT} agent-context
            </summary>
            <pre>{d.p.context}</pre>
          </details>
        )}
        <p className="tm__cmd">
          <b>$</b> <span className="tm__cur" />
        </p>
      </div>
    </section>
  );
}
