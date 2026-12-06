import { randomBytes } from "node:crypto";
import type { AgentName, Package, ScanEvent } from "@sinon/shared";
import type { Challenge } from "../ajax/consent.ts";
import type { TargetMap } from "./recon.ts";

/**
 * awaiting_consent: challenge issued, nothing signed or paid.
 * pending: consent verified, waiting for settlement. No job runs in this state.
 * running, done, failed: after settlement.
 */
export type ScanStatus = "awaiting_consent" | "pending" | "running" | "done" | "failed";

export type Module = Extract<AgentName, "patroclus" | "diomedes" | "odysseus">;

export interface Mission {
  instruction: string;
  seller: string;
  budget: { amount: string; asset: string; network: string };
}

export interface Payment {
  txId: string;
  payer?: string;
  network: string;
  amount: string;
  asset: string;
}

export interface Scan {
  id: string;
  status: ScanStatus;
  package?: Package;
  target: TargetMap;
  challenge: Challenge;
  consentVerified: boolean;
  payment?: Payment;
  mission?: Mission;
  /** Code modules that found an issue; a free rescan reruns only these. */
  findings: Module[];
  verdict?: "pass" | "fail" | "not-proven";
  report?: unknown;
  parentId?: string;
  freeRescanAt?: string;
  events: ScanEvent[];
  createdAt: string;
}

export interface ScanStore {
  create(scan: Omit<Scan, "events" | "createdAt" | "findings">): Promise<Scan>;
  get(id: string): Promise<Scan | null>;
  update(id: string, patch: Partial<Scan>): Promise<Scan>;
  /**
   * Scans owned by a Hedera account, newest first. Owned means the account paid for the scan
   * (`payment.payer`) or is the agent it ran against (`challenge.consent.target.hederaAccount`), so
   * a free rescan with no payment is still listed through its target.
   */
  list(account: string): Promise<Scan[]>;
}

/** True when the account paid for the scan or is the agent it ran against. */
export function scanOwnedBy(scan: Scan, account: string): boolean {
  return scan.payment?.payer === account || scan.challenge.consent.target.hederaAccount === account;
}

export const newScanId = () => `sc_${randomBytes(8).toString("hex")}`;

/** In-memory store, the default. The SQLite store (`sqliteStore`) implements the same interface. */
export function memoryStore(): ScanStore {
  const scans = new Map<string, Scan>();
  return {
    async create(fields) {
      const scan: Scan = {
        ...fields,
        findings: [],
        events: [],
        createdAt: new Date().toISOString(),
      };
      scans.set(scan.id, scan);
      return scan;
    },
    async get(id) {
      return scans.get(id) ?? null;
    },
    async update(id, patch) {
      const scan = scans.get(id);
      if (!scan) throw new Error(`unknown scan ${id}`);
      Object.assign(scan, patch);
      return scan;
    },
    async list(account) {
      return [...scans.values()]
        .filter((scan) => scanOwnedBy(scan, account))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  };
}

type Listener = (event: ScanEvent | null) => void;

/** Fan-out of scan events to SSE subscribers. `null` closes the stream. */
export function eventHub(store: ScanStore) {
  const listeners = new Map<string, Set<Listener>>();
  return {
    async emit(event: ScanEvent) {
      const scan = await store.get(event.scanId);
      if (scan) await store.update(scan.id, { events: [...scan.events, event] });
      for (const l of listeners.get(event.scanId) ?? []) l(event);
    },
    close(scanId: string) {
      for (const l of listeners.get(scanId) ?? []) l(null);
      listeners.delete(scanId);
    },
    subscribe(scanId: string, listener: Listener) {
      const set = listeners.get(scanId) ?? new Set();
      set.add(listener);
      listeners.set(scanId, set);
      return () => set.delete(listener);
    },
  };
}
export type EventHub = ReturnType<typeof eventHub>;
