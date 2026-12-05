import type { Client } from "@hiero-ledger/sdk";
import { type HederaNetwork, submitJson } from "@sinon/hedera";
import {
  type Account,
  type Address,
  type Chain,
  keccak256,
  type PublicClient,
  type Transport,
  toHex,
  type WalletClient,
} from "viem";
import { PARENT_NAME } from "./addresses.ts";
import { evmAddressOf, type GateNetwork, HEDERA_GATE, writeHederaVerdict } from "./gate.ts";
import { createSubname, subnameExists } from "./registry.ts";
import type { Verdict } from "./verdict.ts";
import { writeVerdict } from "./write.ts";

/** The full scan report. Only its hash and the public summary leave Sinon; the owner gets the rest. */
export interface ScanReport {
  v: 1;
  scanId: string;
  package: string;
  target: { endpoint: string; hederaAccount?: string };
  verdict: "pass" | "fail" | "not-proven";
  /** e.g. `replay:critical,overpay:none` */
  findings: string;
  evidence: { summary: string; settlementTxIds: string[]; explorerUrl?: string };
  ts: string;
}

/** What goes on the public `sinon-reports` topic. */
export interface PublicReport {
  v: 1;
  scanId: string;
  ens: string;
  reportHash: string;
  status: Verdict["status"];
  findings: string;
  evidence: { summary: string; settlementTxIds: string[] };
  ts: string;
}

export const VERDICT_TTL_DAYS = 30;

/** ENS status for a Calchas verdict. Not proven is never shown as pass. */
export function statusOf(verdict: ScanReport["verdict"]): Verdict["status"] {
  return verdict === "not-proven" ? "inconclusive" : verdict;
}

/** Stable hash of the full report (keys sorted), published so the owner can prove the report is unchanged. */
export function reportHash(report: ScanReport): string {
  const canonical = JSON.stringify(report, Object.keys(flatten(report)).sort());
  return keccak256(toHex(canonical));
}

function flatten(
  value: unknown,
  prefix = "",
  out: Record<string, true> = {},
): Record<string, true> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) {
      out[k] = true;
      flatten(v, `${prefix}${k}.`, out);
    }
  }
  return out;
}

/** A DNS-safe label for a target, from its host's first label (`researchbot.app` -> `researchbot`). */
export function labelForEndpoint(endpoint: string): string {
  const host = new URL(endpoint).hostname.split(".")[0] ?? "";
  const label = host
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!label) throw new Error(`cannot derive a label from ${endpoint}`);
  return label;
}

export function buildVerdict(
  report: ScanReport,
  hash: string,
  hcsTopic: string,
  now = new Date(report.ts),
): Verdict {
  return {
    status: statusOf(report.verdict),
    lastScan: now.toISOString(),
    expires: new Date(now.getTime() + VERDICT_TTL_DAYS * 86_400_000).toISOString(),
    findings: report.findings,
    reportHash: hash,
    hcsTopic,
    target: report.target.hederaAccount ?? report.target.endpoint,
  };
}

export interface PublishDeps {
  /** Calchas: holds the registrar role on the user registry and the sinon:* setter roles. */
  wallet: WalletClient<Transport, Chain, Account>;
  pub: PublicClient;
  ens: { userRegistry: Address; verdictResolver: Address; teamOwner: Address };
  hcs: { client: Client; network: HederaNetwork; reportsTopic: string };
  /** Also record the verdict on the Hedera Verdict Gate (needs a target Hedera account). */
  gate?: {
    network: GateNetwork;
    wallet: WalletClient<Transport, Chain, Account>;
    pub: PublicClient;
  };
}

export interface Published {
  name: string;
  reportHash: string;
  hcsTx: string;
  hcsExplorerUrl: string;
  createdSubnameTx?: string;
  verdictTx: string;
  /** Tx on the Hedera Verdict Gate, when `deps.gate` was given and the target has a Hedera account. */
  gateTx?: string;
}

/**
 * Publishes one finished scan: public summary + report hash on HCS first (the evidence), then the
 * verdict on `<label>.sinonai.eth` pointing back to that topic. Creates the subname if missing,
 * owned by the team wallet.
 */
export async function publishScanResult(
  report: ScanReport,
  label: string,
  deps: PublishDeps,
): Promise<Published> {
  const name = `${label}.${PARENT_NAME}`;
  const hash = reportHash(report);
  const status = statusOf(report.verdict);

  const message: PublicReport = {
    v: 1,
    scanId: report.scanId,
    ens: name,
    reportHash: hash,
    status,
    findings: report.findings,
    evidence: {
      summary: report.evidence.summary,
      settlementTxIds: report.evidence.settlementTxIds,
    },
    ts: report.ts,
  };
  const hcs = await submitJson(deps.hcs.client, deps.hcs.network, deps.hcs.reportsTopic, message);

  let createdSubnameTx: string | undefined;
  if (!(await subnameExists(deps.pub, deps.ens.userRegistry, label))) {
    createdSubnameTx = await createSubname(deps.wallet, deps.pub, {
      registry: deps.ens.userRegistry,
      label,
      owner: deps.ens.teamOwner,
      resolver: deps.ens.verdictResolver,
    });
  }
  const verdict = buildVerdict(report, hash, deps.hcs.reportsTopic);
  const verdictTx = await writeVerdict(deps.wallet, deps.pub, {
    resolver: deps.ens.verdictResolver,
    name,
    verdict,
  });

  let gateTx: string | undefined;
  if (deps.gate && report.target.hederaAccount) {
    const cfg = HEDERA_GATE[deps.gate.network];
    const target = await evmAddressOf(report.target.hederaAccount, cfg.mirror);
    gateTx = await writeHederaVerdict(deps.gate.wallet, deps.gate.pub, {
      registry: cfg.registry,
      target,
      verdict,
    });
  }
  return {
    name,
    reportHash: hash,
    hcsTx: hcs.txId,
    hcsExplorerUrl: hcs.explorerUrl,
    createdSubnameTx,
    verdictTx,
    gateTx,
  };
}
