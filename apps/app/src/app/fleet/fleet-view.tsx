"use client";

// About Sinon: sinonai.eth's records and the line-up map on the left, every soldier as one row on
// the right, grouped by kind, each with its live ENS description and the steps it takes in a scan.

import Link from "next/link";
import { useState } from "react";
import { PARENT } from "@/lib/ens";
import { KIND_LABEL, type Kind, SOLDIERS, type Soldier, STEPS } from "./army";
import { Graph } from "./graph";
import { type FleetRow, identity, show, state, useSinon } from "./parts";
import "./fleet.css";

type Data = ReturnType<typeof useSinon>;

const GROUPS: { kind: Kind; title: string; say: string }[] = [
  { kind: "lead", title: "Lead", say: "Runs the scan from start to verdict." },
  {
    kind: "llm",
    title: "Model",
    say: "Think and write. No keys, no money, a fixed menu of moves.",
  },
  { kind: "code", title: "Code", say: "Gate, attack, judge and pay. Only code touches money." },
  { kind: "target", title: "Targets", say: "Demo agents Sinon is allowed to attack." },
];

function roleOf(s: Soldier, m: FleetRow | null, fleet: Data["fleet"]) {
  if (s.role) return { text: s.role, muted: false };
  const waiting = state(fleet);
  if (waiting) return { text: `${waiting}…`, muted: true };
  return m?.description
    ? { text: m.description, muted: false }
    : { text: "No description record yet", muted: true };
}

const stepsOf = (key: string) => STEPS.filter((st) => st.who.includes(key)).map((st) => st.stage);

export function FleetView() {
  const d = useSinon();
  const [pick, setPick] = useState("agamemnon");
  const rows = [...(d.own ?? []), ...(d.targets ?? [])];
  const row = (key: string) => rows.find((m) => m.label === key) ?? null;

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

      <div className="ab-b">
        <aside className="box ab-b__id" aria-label={`${PARENT} records`}>
          <div className="box__head">
            <span>{PARENT}</span>
            <span className="box__meta">{state(d.profile) ?? "Live · Sepolia"}</span>
          </div>
          <div className="ab-b__map">
            <Graph pick={pick} onPick={setPick} />
          </div>
          <dl className="ab-kv">
            {identity(d.p).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{state(d.profile) ?? show(v)}</dd>
              </div>
            ))}
          </dl>
          {d.p?.context && (
            <details className="ctx">
              <summary>agent-context record</summary>
              <pre>{d.p.context}</pre>
            </details>
          )}
          <p className="box__foot">Verdicts and money: code only</p>
        </aside>

        <section className="box ab-b__roll" aria-label="Sinon's agents">
          <div className="box__head">
            <span>Every soldier has a name</span>
            <span className="box__meta">
              <i />
              {state(d.fleet) ?? `${SOLDIERS.length} agents`}
            </span>
          </div>
          {GROUPS.map((g) => {
            const list = SOLDIERS.filter((s) => s.kind === g.kind);
            return (
              <div key={g.kind} className="ab-grp">
                <p className="ab-grp__h">
                  <span>
                    <i className={`d d--${g.kind}`} />
                    {g.title} <b>{list.length}</b>
                  </span>
                  <span className="ab-grp__say">{g.say}</span>
                </p>
                <ul className="ab-roll">
                  {list.map((s) => {
                    const m = row(s.key);
                    const r = roleOf(s, m, d.fleet);
                    const steps = stepsOf(s.key);
                    return (
                      <li
                        key={s.key}
                        className={`ab-roll__r${pick === s.key ? " is-on" : ""}`}
                        data-kind={s.kind}
                      >
                        <span className="ab-roll__n">
                          {s.name}
                          <span className={s.role ? "is-muted" : "ab-roll__ens"}>
                            {s.role ? "Internal · no ENS name" : `${s.key}.${PARENT}`}
                          </span>
                        </span>
                        <span className={`ab-roll__d${r.muted ? " is-muted" : ""}`}>{r.text}</span>
                        <span className="ab-roll__x">
                          {s.kind === "target" ? (
                            <Link className="lnk" href={`/verdict?name=${s.key}`}>
                              Check its verdict
                            </Link>
                          ) : steps.length ? (
                            steps.join(" · ")
                          ) : (
                            ((s.role ? null : (state(d.fleet) ?? show(m?.kindRecord))) ??
                            KIND_LABEL[s.kind])
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </section>
      </div>
    </div>
  );
}
