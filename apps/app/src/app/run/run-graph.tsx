// The live network graph: Sinon's agents on the left, the target and the chains on the right. An
// edge lights up while its step runs and settles to done or failed; its label is the evidence the
// event carried (answers counted, a settlement). Driven only by the scan's events.

import type { ScanEvent } from "@/lib/api";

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

const W = 880;
const H = 340;
const AG = { x: 24, w: 196, h: 40 };
const RT = { x: 640, w: 216, h: 40 };

export function RunGraph({
  events,
  kind,
  running,
}: {
  events: ScanEvent[];
  kind: "seller" | "buyer";
  running: boolean;
}) {
  // Nodes: the agents a scan of this kind always uses, plus any other agent that spoke.
  const seen = new Set<Agent>(["ajax", kind === "seller" ? "patroclus" : "diomedes", "calchas"]);
  for (const e of events) seen.add(e.agent);
  const agents = ORDER.filter((a) => seen.has(a));
  const chains: Chain[] = ["hedera", "ens"];
  if (events.some((e) => e.cost?.network.startsWith("eip155"))) chains.push("base");

  // The latest event per agent and per link decides its state.
  const agentState = new Map<Agent, Status>();
  const links = new Map<string, Link>();
  // Answers to the one payment, summed over the replay and race steps.
  let answered = 0;
  for (const e of events) {
    agentState.set(e.agent, e.status);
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

  const slot = (i: number, n: number, top: number, bottom: number) =>
    top + ((bottom - top) / n) * (i + 0.5);
  const pos = new Map<NodeId, { x: number; y: number; w: number }>();
  agents.forEach((a, i) => {
    pos.set(a, { x: AG.x, y: slot(i, agents.length, 8, H - 8), w: AG.w });
  });
  pos.set("target", { x: RT.x, y: 64, w: RT.w });
  chains.forEach((c, i) => {
    pos.set(c, { x: RT.x, y: slot(i, chains.length, 150, H - 8), w: RT.w });
  });

  const targetState: Status | undefined = links.get(
    `${kind === "seller" ? "patroclus" : "diomedes"}>target`,
  )?.status;

  return (
    <svg
      className="gr"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Live network graph of the scan"
    >
      {[...links].map(([key, l]) => {
        const [from, to] = key.split(">") as [NodeId, NodeId];
        const a = pos.get(from);
        const b = pos.get(to);
        if (!a || !b) return null;
        if (from === "target") {
          // Down the right column: the target's settlement lands on Hedera.
          const x = b.x + 40;
          return (
            <g key={key} className={`gr__e gr__e--${l.status}`}>
              <path d={`M ${x} ${a.y + AG.h / 2} L ${x} ${b.y - AG.h / 2}`} />
              {l.label && (
                <text x={x + 10} y={(a.y + b.y) / 2 + 4}>
                  {l.label}
                </text>
              )}
            </g>
          );
        }
        const x1 = a.x + a.w;
        const x2 = b.x;
        const mx = (x1 + x2) / 2;
        return (
          <g key={key} className={`gr__e gr__e--${l.status}`}>
            <path d={`M ${x1} ${a.y} C ${mx} ${a.y}, ${mx} ${b.y}, ${x2} ${b.y}`} />
            {l.label && (
              <text x={mx} y={(a.y + b.y) / 2 - 6} textAnchor="middle">
                {l.label}
              </text>
            )}
          </g>
        );
      })}
      {agents.map((a) => (
        <Node
          key={a}
          at={pos.get(a)}
          name={a.toUpperCase()}
          role={ROLE[a]}
          status={agentState.get(a)}
        />
      ))}
      <Node at={pos.get("target")} name="TARGET" role={roleOfTarget(kind)} status={targetState} />
      {chains.map((c) => (
        <Node
          key={c}
          at={pos.get(c)}
          name={CHAIN[c].name}
          role={CHAIN[c].role}
          status={chainState(c, links)}
          chain
        />
      ))}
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
  chain,
}: {
  at: { x: number; y: number; w: number } | undefined;
  name: string;
  role: string;
  status: Status | undefined;
  chain?: boolean;
}) {
  if (!at) return null;
  const h = AG.h;
  return (
    <g
      className={`gr__n gr__n--${status ?? "idle"}${chain ? " gr__n--chain" : ""}`}
      transform={`translate(${at.x} ${at.y - h / 2})`}
    >
      <rect width={at.w} height={h} />
      <rect className="gr__bar" width={3} height={h} />
      <text className="gr__name" x={14} y={17}>
        {name}
      </text>
      <text className="gr__role" x={14} y={31}>
        {role}
      </text>
    </g>
  );
}
