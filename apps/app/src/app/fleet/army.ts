// Sinon's line-up as the landing page draws it: Agamemnon in the middle, his soldiers around him,
// the demo targets on the right. Internal soldiers have no ENS name, so their roles are fixed here;
// every ENS name's description is read live and shown in place of these.

export type Kind = "lead" | "llm" | "code" | "target";

export type Soldier = {
  key: string;
  name: string;
  kind: Kind;
  x: number;
  y: number;
  /** Label position, under or over the node. */
  ty: number;
  tx?: number;
  /** Set only for soldiers with no ENS name. */
  role?: string;
};

export const KIND_LABEL: Record<Kind, string> = {
  lead: "Lead",
  llm: "Model",
  code: "Code",
  target: "Target",
};

export const SOLDIERS: Soldier[] = [
  { key: "agamemnon", name: "Agamemnon", kind: "lead", x: 236, y: 150, ty: 180 },
  { key: "telemachus", name: "Telemachus", kind: "llm", x: 178.6, y: 50.2, ty: 32 },
  { key: "odysseus", name: "Odysseus", kind: "llm", x: 293.4, y: 50.2, ty: 32 },
  {
    key: "diomedes",
    name: "Diomedes",
    kind: "code",
    x: 374.6,
    y: 108.7,
    ty: 90.5,
    role: "Overpayment probe. Does a buyer pay far over the fair price?",
  },
  {
    key: "patroclus",
    name: "Patroclus",
    kind: "code",
    x: 374.6,
    y: 191.3,
    ty: 214.5,
    role: "Replay and race probe. One payment proof, used again.",
  },
  { key: "calchas", name: "Calchas", kind: "code", x: 293.4, y: 249.8, ty: 273.5 },
  { key: "nestor", name: "Nestor", kind: "llm", x: 178.6, y: 249.8, ty: 273.5 },
  {
    key: "palamedes",
    name: "Palamedes",
    kind: "code",
    x: 97.4,
    y: 191.3,
    ty: 214.5,
    role: "Treasurer. Prices, budgets, the HCS ledger, saving mode.",
  },
  {
    key: "ajax",
    name: "Ajax",
    kind: "code",
    x: 97.4,
    y: 108.7,
    ty: 90.5,
    role: "Gatekeeper. Checks consent, scope and payment, turns away the rest.",
  },
  { key: "helen", name: "Helen", kind: "target", x: 432.6, y: 56.7, ty: 38.5 },
  { key: "achilles", name: "Achilles", kind: "target", x: 414.6, y: 263.3, ty: 287 },
  {
    key: "achilles-buyer",
    name: "Achilles-Buyer",
    kind: "target",
    x: 436,
    y: 150,
    ty: 132,
    tx: 426,
  },
];

/** Probes reaching the targets they test. */
export const ATTACKS: [string, string][] = [
  ["diomedes", "helen"],
  ["patroclus", "achilles"],
  ["diomedes", "achilles-buyer"],
];

/** How one scan runs, step by step, ending in the verdict on ENS. */
export const STEPS: { stage: string; who: string[] }[] = [
  { stage: "Gate", who: ["ajax"] },
  { stage: "Recon", who: ["telemachus"] },
  { stage: "Attack", who: ["odysseus", "patroclus", "diomedes"] },
  { stage: "Decide and sign", who: ["calchas"] },
  { stage: "Report", who: ["nestor"] },
];
