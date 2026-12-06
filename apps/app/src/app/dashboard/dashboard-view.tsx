"use client";

// The owner's dashboard: the scans this wallet paid for, found on Sinon's ledger (each revenue line
// carries the payer and the scan id), then each scan read from the backend for its target and
// verdict. A scan the backend no longer holds keeps its ledger facts and shows the rest as a dash.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DASH, Ext, short } from "@/components/ui";
import { getScan, type ScanRecord } from "@/lib/api";
import { BOOKS, type Lane, readLedger } from "@/lib/ledger";
import { txLink, units } from "@/lib/money";
import { setAccount, useAccount } from "@/lib/session";
import "./dashboard.css";

const LANE: Lane = process.env.NEXT_PUBLIC_HEDERA_NETWORK === "mainnet" ? "mainnet" : "testnet";

interface Paid {
  scanId: string;
  /** Consensus time, `seconds.nanos`. */
  at: string;
  purpose: string;
  amount?: string;
  asset?: string;
  txId?: string;
  /** The scan as the backend holds it; null when it could not be read. */
  scan: ScanRecord | null;
}

type Read =
  | { phase: "idle" }
  | { phase: "reading" }
  | { phase: "error"; message: string }
  | { phase: "done"; paid: Paid[] };

const when = (at: string) => {
  const d = new Date(Number(at.split(".")[0]) * 1000);
  return Number.isNaN(d.getTime()) ? at : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};
const pkgOf = (purpose: string) => purpose.replace(/^scan\s+/, "");
const hostOf = (endpoint: string) => {
  try {
    const u = new URL(endpoint);
    return `${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return endpoint;
  }
};
const nameOf = (s: ScanRecord) =>
  s.target.agentCard?.name || s.consent?.target.ens || hostOf(s.target.endpoint);

function Verdict({ scan }: { scan: ScanRecord | null }) {
  if (!scan) return <span className="is-muted">{DASH}</span>;
  if (scan.status === "running" || scan.status === "pending")
    return <span className="dsh__v">Running</span>;
  if (!scan.verdict) return <span className="is-muted">{DASH}</span>;
  const cls = scan.verdict === "pass" ? "c-pass" : scan.verdict === "fail" ? "c-fail" : "c-warn";
  return (
    <b className={`dsh__v ${cls}`}>{scan.verdict === "not-proven" ? "Not proven" : scan.verdict}</b>
  );
}

/** Sums of what this wallet paid, per asset, from the ledger lines. */
function spent(paid: Paid[]): string {
  const by = new Map<string, bigint>();
  for (const p of paid) {
    if (!p.amount || !p.asset) continue;
    by.set(p.asset, (by.get(p.asset) ?? 0n) + BigInt(p.amount));
  }
  if (by.size === 0) return DASH;
  return [...by].map(([asset, v]) => units(v.toString(), asset)).join(" · ");
}

interface Agent {
  key: string;
  name: string;
  endpoint: string;
  latest: Paid;
  scans: number;
}

/** One row per endpoint, from the scans that could be read; the latest scan speaks for it. */
function agentsOf(paid: Paid[]): Agent[] {
  const by = new Map<string, Agent>();
  for (const p of paid) {
    if (!p.scan) continue;
    const key = p.scan.target.endpoint;
    const a = by.get(key);
    if (!a) by.set(key, { key, name: nameOf(p.scan), endpoint: key, latest: p, scans: 1 });
    else {
      a.scans++;
      if (p.at > a.latest.at) a.latest = p;
    }
  }
  return [...by.values()].sort((x, y) => (x.latest.at < y.latest.at ? 1 : -1));
}

export function DashboardView() {
  const account = useAccount();
  const [read, setRead] = useState<Read>({ phase: "idle" });
  const [busy, setBusy] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  // A wallet session from an earlier visit comes back without a click.
  useEffect(() => {
    if (account) return;
    import("@/lib/wallet")
      .then((w) => w.restore())
      .then((a) => a && setAccount(a))
      .catch(() => {});
  }, [account]);

  const onConnect = useCallback(async () => {
    setBusy(true);
    setWalletError(null);
    try {
      const w = await import("@/lib/wallet");
      setAccount(await w.connect());
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : "The wallet did not connect.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void nonce; // bumped to read again
    if (!account) {
      setRead({ phase: "idle" });
      return;
    }
    let alive = true;
    setRead({ phase: "reading" });
    (async () => {
      const ledger = await readLedger(LANE);
      const mine = ledger.lines.filter(
        (l) =>
          l.entry.type === "revenue" && l.entry.scanId && l.entry.counterparty?.account === account,
      );
      const paid = await Promise.all(
        mine.map(async (l): Promise<Paid> => {
          const e = l.entry;
          const scan = await getScan(e.scanId as string).catch(() => null);
          return {
            scanId: e.scanId as string,
            at: l.at,
            purpose: e.purpose,
            amount: e.amount,
            asset: e.asset,
            txId: e.txId,
            scan,
          };
        }),
      );
      return paid.sort((a, b) => (a.at < b.at ? 1 : -1));
    })().then(
      (paid) => alive && setRead({ phase: "done", paid }),
      (e) =>
        alive &&
        setRead({
          phase: "error",
          message: e instanceof Error ? e.message : "Could not read the ledger.",
        }),
    );
    return () => {
      alive = false;
    };
  }, [account, nonce]);

  const paid = read.phase === "done" ? read.paid : null;
  const agents = paid ? agentsOf(paid) : [];
  const unread = paid ? paid.filter((p) => !p.scan).length : 0;
  const open = agents.filter((a) => a.latest.scan?.verdict === "fail").length;

  return (
    <div className="pg">
      <header className="ph">
        <h1 className="ph__t">
          Dashboard
          <span className="ph__sub">Your agents and scans</span>
        </h1>
        <p className="ph__p">
          The scans this wallet paid for, found on Sinon's ledger on Hedera, each with the agent it
          tested and its verdict. Open a scan for its report and the free rescan.{" "}
          <Link className="dsh__open" href="/scan">
            New scan
          </Link>
        </p>
      </header>

      {!account ? (
        <section className="box" aria-label="Wallet">
          <div className="box__head">
            <span>Wallet</span>
          </div>
          <div className="dsh__connect">
            <p>Connect the wallet you paid with. Your scans are found by the account that paid.</p>
            <button type="button" className="btn" onClick={onConnect} disabled={busy}>
              {busy ? "Opening wallet…" : "[ Connect HashPack ]"}
            </button>
          </div>
          {walletError && <p className="dsh__err">{walletError}</p>}
        </section>
      ) : read.phase === "error" ? (
        <section className="box" aria-label="Scans">
          <div className="st st--error">
            <span className="st__word">Unread</span>
            <p className="st__say">
              {read.message}{" "}
              <button type="button" className="dsh__retry" onClick={() => setNonce((n) => n + 1)}>
                Read again
              </button>
            </p>
          </div>
        </section>
      ) : (
        <>
          <section className="box" aria-label="Figures">
            <div className="box__head">
              <span>{short(account, 10)}</span>
              <span className="box__meta">
                {read.phase === "done" ? `${LANE} ledger` : "Reading"}
              </span>
            </div>
            <div className="dsh__figs">
              <div>
                <span className="dsh__lbl">Agents</span>
                <b className="dsh__val">{paid ? agents.length : DASH}</b>
                <span className="dsh__note">
                  {unread > 0
                    ? `From the scans read; ${unread} not held by the backend`
                    : "Endpoints you scanned"}
                </span>
              </div>
              <div>
                <span className="dsh__lbl">Scans</span>
                <b className="dsh__val">{paid ? paid.length : DASH}</b>
                <span className="dsh__note">Paid, from the ledger; free rescans are not on it</span>
              </div>
              <div className={open > 0 ? "c-fail" : undefined}>
                <span className="dsh__lbl">Failing</span>
                <b className="dsh__val">{paid ? open : DASH}</b>
                <span className="dsh__note">Agents whose latest scan failed</span>
              </div>
              <div>
                <span className="dsh__lbl">Spent</span>
                <b className="dsh__val">{paid ? spent(paid) : DASH}</b>
                <span className="dsh__note">On scans, from this wallet</span>
              </div>
            </div>
          </section>

          <section className="box" aria-label="Your agents">
            <div className="box__head">
              <span>Your agents</span>
              <span className="box__meta">{paid ? agents.length : DASH}</span>
            </div>
            {!paid ? (
              <p className="dsh__none">
                Reading the ledger topic {BOOKS[LANE].topicId} from the Mirror Node.
              </p>
            ) : agents.length === 0 ? (
              <p className="dsh__none">
                {paid.length === 0
                  ? "No scan paid from this wallet yet."
                  : "The backend holds none of your scans, so their agents cannot be read."}{" "}
                <Link className="dsh__open" href="/scan">
                  Scan an agent
                </Link>
              </p>
            ) : (
              <div className="dsh__scroll">
                <table className="dsh__tb">
                  <thead>
                    <tr>
                      <th>Agent</th>
                      <th>Endpoint</th>
                      <th>Verdict</th>
                      <th>Finding</th>
                      <th>Scans</th>
                      <th>Last scan</th>
                      <th aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody>
                    {agents.map((a) => (
                      <tr key={a.key}>
                        <th>{a.name}</th>
                        <td className="is-muted">{a.endpoint}</td>
                        <td>
                          <Verdict scan={a.latest.scan} />
                        </td>
                        <td>
                          {a.latest.scan?.findings.length
                            ? a.latest.scan.findings.join(", ")
                            : DASH}
                        </td>
                        <td>{a.scans}</td>
                        <td className="is-muted">{when(a.latest.at)}</td>
                        <td>
                          <Link className="dsh__open" href={`/scan?id=${a.latest.scanId}`}>
                            {a.latest.scan?.verdict === "fail" ? "Fix and rescan" : "Open"}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="box" aria-label="Your scans">
            <div className="box__head">
              <span>Your scans</span>
              <span className="box__meta">{paid ? paid.length : DASH}</span>
            </div>
            {!paid ? (
              <p className="dsh__none">Reading.</p>
            ) : paid.length === 0 ? (
              <p className="dsh__none">
                No revenue line on the {LANE} ledger names {account} as the payer.
              </p>
            ) : (
              <div className="dsh__scroll">
                <table className="dsh__tb">
                  <thead>
                    <tr>
                      <th>Paid</th>
                      <th>Scan</th>
                      <th>Agent</th>
                      <th>Package</th>
                      <th>Amount</th>
                      <th>Verdict</th>
                      <th>Payment</th>
                      <th aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody>
                    {paid.map((p) => (
                      <tr key={p.scanId}>
                        <td className="is-muted">{when(p.at)}</td>
                        <th>{p.scanId}</th>
                        <td>
                          {p.scan ? (
                            nameOf(p.scan)
                          ) : (
                            <span className="is-muted">Not held by the backend</span>
                          )}
                        </td>
                        <td>{pkgOf(p.purpose)}</td>
                        <td>{p.amount && p.asset ? units(p.amount, p.asset) : DASH}</td>
                        <td>
                          <Verdict scan={p.scan} />
                        </td>
                        <td>{p.txId ? <Ext href={txLink(p.txId)}>tx</Ext> : DASH}</td>
                        <td>
                          {p.scan ? (
                            <Link className="dsh__open" href={`/scan?id=${p.scanId}`}>
                              Open
                            </Link>
                          ) : (
                            DASH
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
