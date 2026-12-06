"use client";

import type { KeyboardEvent } from "react";
import { ATTACKS, KIND_LABEL, SOLDIERS, type Soldier } from "./army";

const at = (key: string) => SOLDIERS.find((s) => s.key === key) as Soldier;

/** The line-up map: Agamemnon in the middle, each soldier a node to pick. */
export function Graph({ pick, onPick }: { pick: string; onPick: (k: string) => void }) {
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
