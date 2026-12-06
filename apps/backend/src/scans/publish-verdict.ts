import type { Client } from "@hiero-ledger/sdk";
import {
  type GateNetwork,
  HEDERA_GATE,
  labelForEndpoint,
  type PublishDeps,
  publishScanResult,
  type ScanReport,
} from "@sinon/ens/node";
import type { HederaNetwork } from "@sinon/hedera";
import { type Address, createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import type { CalchasVerdict } from "../modules/calchas.ts";
import type { VerdictPublisher } from "./runner.ts";

/** The replay runner's report carries the Calchas verdict; nothing else is published. */
interface ReplayReport {
  calchas?: CalchasVerdict;
}

/** Maps a finished scan to the public report whose hash goes to HCS. Null when there is no verdict. */
export function toScanReport(
  scan: { id: string; package?: string; target: { endpoint: string }; report?: unknown },
  verdict: "pass" | "fail" | "not-proven",
  hederaAccount: string | undefined,
  ts: string,
): ScanReport | null {
  const calchas = (scan.report as ReplayReport | undefined)?.calchas;
  if (!calchas) return null;
  return {
    v: 1,
    scanId: scan.id,
    package: scan.package ?? "unknown",
    target: {
      endpoint: scan.target.endpoint,
      ...(hederaAccount ? { hederaAccount } : {}),
    },
    verdict,
    findings: calchas.finding,
    evidence: {
      summary: calchas.evidence.summary,
      settlementTxIds: calchas.evidence.settlementTxIds,
      ...(calchas.evidence.explorerUrl ? { explorerUrl: calchas.evidence.explorerUrl } : {}),
    },
    ts,
  };
}

export interface PublishConfig {
  network: HederaNetwork;
  /** HCS client that owns the reports topic submit key (the operator). */
  hcs?: Client;
  reportsTopicId?: string;
  ethRpcUrl?: string;
  /** ECDSA key, 0x hex, that holds the ENS setter roles (Calchas). */
  calchasPrivateKey?: string;
  ensUserRegistry?: string;
  ensVerdictResolver?: string;
  ensTeamOwner?: string;
  now?: () => Date;
  /** Seam for tests: the publish writer. Defaults to the real publishScanResult. */
  publishResult?: typeof publishScanResult;
}

/**
 * Builds the post-verdict publisher from env, or returns undefined with a log when any piece is
 * missing so a scan still runs without it. ENS verdict writes are Calchas's area; this only wires
 * the published helper once its keys, RPC and registry addresses are configured.
 */
export function createVerdictPublisher(cfg: PublishConfig): VerdictPublisher | undefined {
  const missing = (
    [
      ["REPORTS_TOPIC_ID", cfg.reportsTopicId],
      ["HCS client", cfg.hcs],
      ["ETH_RPC_URL", cfg.ethRpcUrl],
      ["CALCHAS_PRIVATE_KEY", cfg.calchasPrivateKey],
      ["ENS_USER_REGISTRY", cfg.ensUserRegistry],
      ["ENS_VERDICT_RESOLVER", cfg.ensVerdictResolver],
      ["ENS_TEAM_OWNER", cfg.ensTeamOwner],
    ] as const
  )
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    console.log(`verdict publish disabled: missing ${missing.join(", ")}`);
    return undefined;
  }

  const account = privateKeyToAccount(cfg.calchasPrivateKey as `0x${string}`);
  const transport = http(cfg.ethRpcUrl);

  // The same Calchas key also holds VERDICT_WRITER_ROLE on the Hedera verdict registry, so the
  // gate is written with the HCS report hash and the ENS verdict in one pass. The registry address
  // is a constant per network (packages/ens gate.ts); the gate is skipped where it is not deployed
  // (mainnet today), and a gate failure never aborts the scan: the runner wraps this in try/catch.
  const gateNetwork: GateNetwork | undefined =
    cfg.network in HEDERA_GATE ? (cfg.network as GateNetwork) : undefined;
  let gate: PublishDeps["gate"];
  if (gateNetwork) {
    const chain = HEDERA_GATE[gateNetwork].chain;
    const gateTransport = http(chain.rpcUrls.default.http[0]);
    gate = {
      network: gateNetwork,
      wallet: createWalletClient({ account, chain, transport: gateTransport }),
      pub: createPublicClient({ chain, transport: gateTransport }),
    };
  } else {
    console.log(`verdict gate skipped: no registry on ${cfg.network}`);
  }

  const deps: PublishDeps = {
    wallet: createWalletClient({ account, chain: sepolia, transport }),
    pub: createPublicClient({ chain: sepolia, transport }),
    ens: {
      userRegistry: cfg.ensUserRegistry as Address,
      verdictResolver: cfg.ensVerdictResolver as Address,
      teamOwner: cfg.ensTeamOwner as Address,
    },
    hcs: {
      client: cfg.hcs as Client,
      network: cfg.network,
      reportsTopic: cfg.reportsTopicId as string,
    },
    ...(gate ? { gate } : {}),
  };
  const now = cfg.now ?? (() => new Date());
  const publishResult = cfg.publishResult ?? publishScanResult;

  return async (scan, result) => {
    const hederaAccount = scan.challenge.consent.target.hederaAccount;
    // The store writes scan.report only after the runner returns, but the publisher runs inside the
    // runner. Read the verdict from the fresh result instead, or toScanReport sees no Calchas verdict
    // and returns null, so nothing reaches ENS or the HCS reports topic.
    const report = toScanReport(
      { ...scan, report: result.report },
      result.verdict,
      hederaAccount,
      now().toISOString(),
    );
    if (!report) return null;
    const published = await publishResult(report, labelForEndpoint(scan.target.endpoint), deps);
    console.log(`verdict published for scan ${scan.id}`, JSON.stringify(published));
    return published;
  };
}
