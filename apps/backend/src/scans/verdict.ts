import {
  ensPublicClient,
  evmAddressOf,
  type GateNetwork,
  HEDERA_GATE,
  type HederaVerdict,
  readHederaVerdict,
  readVerdict,
  type Verdict,
} from "@sinon/ens";
import { Hono } from "hono";
import { type Address, createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";

/** A Hedera account id, `0.0.1234`. */
const isHederaId = (s: string): boolean => /^0\.0\.\d+$/.test(s);
/** An EVM address. */
const isEvmAddress = (s: string): boolean => /^0x[0-9a-fA-F]{40}$/.test(s);

/**
 * The gate status as the verdict endpoint reports it. `none` means the target was never scanned,
 * `expired` a pass past its expiry, `unreachable` a registry call that failed, and `not-configured`
 * a network with no gate deployed. Only `isSafe` from the registry decides a safe target.
 */
export type GateStatus =
  | "pass"
  | "fail"
  | "inconclusive"
  | "none"
  | "expired"
  | "unreachable"
  | "not-configured";

export interface GateView {
  address: Address;
  isSafe: boolean;
  status: GateStatus;
  expiry: string | null;
  lastScan: string | null;
  reportHash: string | null;
  findings: string | null;
}

export interface VerdictDeps {
  /**
   * Reads the Hedera verdict gate for a target (a Hedera account id or EVM address). Null when the
   * gate is not deployed on this network, so the endpoint answers an honest `not-configured`.
   */
  gate: ((target: string) => Promise<GateView>) | null;
  /** The explorer link to the registry contract, shown with the gate status. */
  registryUrl?: string;
  /** Resolves an ENS name to its recorded verdict (and `sinon:target`). Absent when ENS is off. */
  ens?: (name: string) => Promise<Verdict | null>;
  now?: () => Date;
}

/** Maps a raw registry read into the endpoint's view, deriving `expired` from the expiry. */
export function toGateView(address: Address, v: HederaVerdict, now = new Date()): GateView {
  const expiry = v.expires > 0 ? new Date(v.expires * 1000).toISOString() : null;
  const expired = v.status === "pass" && v.expires > 0 && v.expires * 1000 < now.getTime();
  return {
    address,
    isSafe: v.isSafe,
    status: expired ? "expired" : v.status,
    expiry,
    lastScan: v.lastScan > 0 ? new Date(v.lastScan * 1000).toISOString() : null,
    reportHash: v.reportHash && v.reportHash !== `0x${"0".repeat(64)}` ? v.reportHash : null,
    findings: v.findings || null,
  };
}

/** Builds the live gate reader from the network's registry, or null where no gate is deployed. */
export function createGateReader(network: string): {
  read: (target: string) => Promise<GateView>;
  registryUrl: string;
} | null {
  const cfg = HEDERA_GATE[network as GateNetwork];
  if (!cfg) return null;
  const client = createPublicClient({ chain: cfg.chain, transport: http() });
  const net = (network as GateNetwork).split(":")[1];
  return {
    registryUrl: `https://hashscan.io/${net}/contract/${cfg.registry}`,
    read: async (target) => {
      const address = await evmAddressOf(target, cfg.mirror);
      return toGateView(address, await readHederaVerdict(client, cfg.registry, address));
    },
  };
}

/** Builds the ENS verdict reader on Sepolia, or undefined when no RPC is configured. */
export function createEnsReader(
  rpcUrl?: string,
): ((name: string) => Promise<Verdict | null>) | undefined {
  if (!rpcUrl) return undefined;
  const client = ensPublicClient(sepolia, rpcUrl);
  return (name) => readVerdict(client, name);
}

/**
 * `GET /v1/verdict/:name` reads a target's verdict live. The name can be an ENS name
 * (`achilles.sinonai.eth`), a Hedera account id, or an EVM address. The ENS verdict is read from
 * Sepolia when configured; the on-chain gate status (`isSafe`, status, expiry) is read live from
 * `SinonVerdictRegistry` on Hedera. When the gate is unreachable or undeployed the status is
 * honest, never a fabricated pass.
 */
export function verdictRoutes(deps: VerdictDeps) {
  const app = new Hono();
  const now = deps.now ?? (() => new Date());

  app.get("/v1/verdict/:name", async (c) => {
    const name = c.req.param("name");

    const direct = isHederaId(name) || isEvmAddress(name);
    const ensVerdict = !direct && deps.ens ? await deps.ens(name).catch(() => null) : null;
    const target = direct ? name : (ensVerdict?.target ?? null);

    let gate: GateView | { status: GateStatus; isSafe: boolean };
    if (!deps.gate) {
      gate = { status: "not-configured", isSafe: false };
    } else if (!target || !(isHederaId(target) || isEvmAddress(target))) {
      // No Hedera target to key the gate by (name not found, or target is an endpoint URL).
      gate = { status: "none", isSafe: false };
    } else {
      try {
        gate = await deps.gate(target);
      } catch (err) {
        console.error(`gate read failed for ${target}`, err);
        gate = { status: "unreachable", isSafe: false };
      }
    }

    return c.json({
      name,
      target,
      address: "address" in gate ? gate.address : null,
      isSafe: gate.isSafe,
      status: gate.status,
      expiry: "expiry" in gate ? gate.expiry : null,
      lastScan: "lastScan" in gate ? gate.lastScan : null,
      reportHash: "reportHash" in gate ? gate.reportHash : null,
      findings: "findings" in gate ? gate.findings : null,
      ...(deps.registryUrl ? { registry: deps.registryUrl } : {}),
      ens: ensVerdict,
      ts: now().toISOString(),
    });
  });

  return app;
}
