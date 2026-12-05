// The live network graph, drawn as the line-up's radar. An
// edge lights up while its step runs and settles to done or failed; its label is the evidence the
// event carried (answers counted, a settlement). Driven only by the scan's events.

import type { ScanEvent } from "@/lib/api";
import { SOLDIERS } from "../fleet/army";

type Agent = ScanEvent["agent"];
type Step = ScanEvent["step"];
type Status = ScanEvent["status"];
type Chain = "hedera" | "ens" | "base";
type NodeId = Agent | "target" | Chain;

// Attackers on top, next to the target; the agents that pay, judge and publish below, next to the chains.
const ORDER: Agent[] = [
  "telemachus",
  "patroclus",
  "diomedes",
  "odysseus",
  "ajax",
  "calchas",
  "nestor",
  "agamemnon",
  "palamedes",
];

const ROLE: Record<Agent, string> = {
  agamemnon: "runs the scan",
  telemachus: "recon",
  odysseus: "prompt injection",
  nestor: "writes the report",
  ajax: "consent, payment",
  patroclus: "replay, race",
  diomedes: "overpayment",
  calchas: "verdict, from the chain",
  palamedes: "budget, ledger",
};

const CHAIN: Record<Chain, { name: string; role: string }> = {
  hedera: { name: "HEDERA", role: "x402, Mirror Node" },
  ens: { name: "ENS", role: "the verdict" },
  base: { name: "BASE", role: "paid inference" },
};

/** Which links a step uses. The agent is the one that emitted the event. */
function linksOf(agent: Agent, step: Step): [NodeId, NodeId][] {
  switch (step) {
    case "payment":
      return [[agent, "hedera"]];
    case "consent":
    case "recon":
    case "overpay":
    case "injection":
      return [[agent, "target"]];
    case "replay":
    case "race":
      return [
        [agent, "target"],
        ["target", "hedera"],
      ];
    case "verdict":
      return [[agent, "hedera"]];
    case "publish":
      return [
        [agent, "ens"],
        [agent, "hedera"],
      ];
    default:
      return [];
  }
}

interface Link {
  status: Status;
  label?: string;
}

// The radar: Agamemnon in the middle, his soldiers around him on the line-up's own angles (the
// About page's map), the target and the chains on the right. Spokes tie each soldier to Agamemnon;
// a step's link runs from the soldier that emitted it to what it touched.
const W = 800;
const H = 372;
const C = { x: 290, y: 180 };
const SCALE = 1.3;
const LEAD = SOLDIERS.find((s) => s.key === "agamemnon") ?? { x: 236, y: 150 };

/** Where each node sits; soldiers keep the map's angles, scaled out from Agamemnon. */
const AT: Record<NodeId, { x: number; y: number; label: "up" | "down" }> = (() => {
  const at = {} as Record<NodeId, { x: number; y: number; label: "up" | "down" }>;
  for (const s of SOLDIERS) {
    if (s.kind === "target") continue;
    at[s.key as Agent] = {
      x: C.x + (s.x - LEAD.x) * SCALE,
      y: C.y + (s.y - LEAD.y) * SCALE,
      label: s.ty < s.y ? "up" : "down",
    };
  }
  at.target = { x: 660, y: 70, label: "up" };
  at.hedera = { x: 660, y: 270, label: "down" };
  at.ens = { x: 760, y: 320, label: "down" };
  at.base = { x: 60, y: 330, label: "down" };
  return at;
})();

const RINGS = [36, 72, 108, 144, 180, 216, 252];

export function RunGraph({
  events,
  kind,
  running,
}: {
  events: ScanEvent[];
  kind: "seller" | "buyer";
  running: boolean;
}) {
  const chains: Chain[] = ["hedera", "ens"];
  if (events.some((e) => e.cost?.network.startsWith("eip155"))) chains.push("base");

  // The latest event per agent and per link decides its state.
  const agentState = new Map<Agent, Status>();
  const links = new Map<string, Link>();
  // Answers to the one payment, summed over the replay and race steps.
  let answered = 0;
  let last: Agent | undefined;
  for (const e of events) {
    agentState.set(e.agent, e.status);
    if (e.status === "running") last = e.agent;
    if ((e.step === "replay" || e.step === "race") && e.status === "done")
      answered += e.evidence?.responses ?? 0;
    for (const [from, to] of linksOf(e.agent, e.step)) {
      const key = `${from}>${to}`;
      const prev = links.get(key);
      links.set(key, { status: e.status, label: labelOf(e, from, to, answered) ?? prev?.label });
    }
  }
  // A step left running when the scan has ended did not finish.
  if (!running) {
    for (const [k, l] of links)
      if (l.status === "running") links.set(k, { ...l, status: "failed" });
    for (const [a, s] of agentState) if (s === "running") agentState.set(a, "failed");
  }
  // The brackets lock on the soldier at work, else on Agamemnon.
  const lock = running && last && agentState.get(last) === "running" ? AT[last] : AT.agamemnon;

  const targetState: Status | undefined = links.get(
    `${kind === "seller" ? "patroclus" : "diomedes"}>target`,
  )?.status;
  const soldiers = ORDER.filter((a) => a !== "agamemnon");

  return (
    <svg
      className="gr"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Live network graph of the scan"
    >
      <defs>
        <radialGradient id="gr-glow">
          <stop offset="0" stopColor="rgba(242, 18, 11, 0.16)" />
          <stop offset="1" stopColor="rgba(242, 18, 11, 0)" />
        </radialGradient>
      </defs>
      <circle cx={C.x} cy={C.y} r={RINGS.at(-1)} fill="url(#gr-glow)" />
      {RINGS.map((r) => (
        <circle key={r} className="gr__ring" cx={C.x} cy={C.y} r={r} />
      ))}
      {soldiers.map((a) => (
        <line
          key={a}
          className={`gr__spoke${agentState.has(a) ? " is-on" : ""}`}
          x1={C.x}
          y1={C.y}
          x2={AT[a].x}
          y2={AT[a].y}
        />
      ))}
      {[...links].map(([key, l]) => {
        const [from, to] = key.split(">") as [NodeId, NodeId];
        const a = AT[from];
        const b = AT[to];
        // Bowed sideways, on the side away from the centre, so links do not run through Agamemnon.
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        let nx = -(b.y - a.y) / len;
        let ny = (b.x - a.x) / len;
        const away = (mx - C.x) * nx + (my - C.y) * ny;
        // Links up to the target bow over the top, clear of the chains below it.
        if (to === "target" ? ny > 0 : away < 0 || (away === 0 && ny < 0)) {
          nx = -nx;
          ny = -ny;
        }
        const near = Math.abs(away) < 90;
        const bow = near ? Math.min(150, len * 0.4) : Math.min(50, len * 0.15);
        const qx = mx + nx * bow;
        const qy = my + ny * bow;
        return (
          <g key={key} className={`gr__e gr__e--${l.status}`}>
            <path d={`M ${a.x} ${a.y} Q ${qx} ${qy} ${b.x} ${b.y}`} />
            {l.label && (
              // On the curve's outer side: beside a steep link, above a flat one.
              <text
                x={(mx + qx) / 2 + nx * 8}
                y={(my + qy) / 2 + (Math.abs(nx) > 0.6 ? 4 : ny < 0 ? -8 : 16)}
                textAnchor={nx > 0.6 ? "start" : nx < -0.6 ? "end" : "middle"}
              >
                {l.label}
              </text>
            )}
          </g>
        );
      })}
      {soldiers.map((a) => (
        <Node key={a} at={AT[a]} name={a} role={ROLE[a]} status={agentState.get(a)} />
      ))}
      <Node at={AT.agamemnon} name="agamemnon" status={agentState.get("agamemnon")} lead />
      <Node at={AT.target} name="target" role={roleOfTarget(kind)} status={targetState} target />
      {chains.map((c) => (
        <Node
          key={c}
          at={AT[c]}
          name={CHAIN[c].name}
          role={CHAIN[c].role}
          status={chainState(c, links)}
          target
        />
      ))}
      <path
        className="gr__lock"
        transform={`translate(${lock.x} ${lock.y})`}
        d="M-14 -8 V-14 H-8 M8 -14 H14 V-8 M14 8 V14 H8 M-8 14 H-14 V8"
      />
    </svg>
  );
}

const roleOfTarget = (kind: "seller" | "buyer") =>
  kind === "seller" ? "your agent, sells" : "your agent, buys";

function chainState(c: Chain, links: Map<string, Link>): Status | undefined {
  let state: Status | undefined;
  for (const [key, l] of links) {
    if (!key.endsWith(`>${c}`)) continue;
    if (l.status === "running") return "running";
    if (l.status === "failed") state = "failed";
    else state ??= "done";
  }
  return state;
}

function labelOf(e: ScanEvent, from: NodeId, to: NodeId, answered: number): string | undefined {
  const n = e.evidence?.responses;
  if (from === "target") return e.status === "done" ? "settles here" : undefined;
  if (e.step === "payment" && e.status === "done") return "scan paid";
  if (e.step === "replay" && e.status === "running") return "buys once, replays";
  if ((e.step === "replay" || e.step === "race") && e.status === "done")
    return `${answered} answered one payment`;
  if (e.step === "verdict" && e.status === "running") return "reads settlements";
  if (e.step === "verdict" && n !== undefined) return `${n} answers counted`;
  if (e.step === "publish" && e.status === "done" && to === "ens") return "verdict and gate";
  return undefined;
}

function Node({
  at,
  name,
  role,
  status,
  lead,
  target,
}: {
  at: { x: number; y: number; label: "up" | "down" };
  name: string;
  role?: string;
  status: Status | undefined;
  lead?: boolean;
  target?: boolean;
}) {
  const up = at.label === "up";
  const y = up ? at.y - (role ? 30 : 18) : at.y + 24;
  return (
    <g
      className={`gr__n gr__n--${status ?? "idle"}${lead ? " gr__n--lead" : ""}${target ? " gr__n--out" : ""}`}
    >
      <circle cx={at.x} cy={at.y} r={lead ? 9 : 6.5} />
      <text className="gr__name" x={at.x} y={y} textAnchor="middle">
        {name.toUpperCase()}
      </text>
      {role && (
        <text className="gr__role" x={at.x} y={y + 13} textAnchor="middle">
          {role}
        </text>
      )}
    </g>
  );
}
