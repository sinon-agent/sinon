"use client";

// The owner's dashboard: the wallet's scans from two places, joined by scan id. The backend lists
// what it holds for the account (`GET /v1/scans?account=`: scans it paid for or that ran against
// it, free rescans included); Sinon's ledger has every paid scan (each revenue line carries the
// payer and the scan id), so a scan the backend no longer holds keeps its ledger facts and a dash
// for the rest. Each scan is then read in full for its agent's name.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DASH, Ext, short } from "@/components/ui";
import { getScan, listScans, type ScanRecord } from "@/lib/api";
import { BOOKS, type Lane, readLedger } from "@/lib/ledger";
import { txLink, units } from "@/lib/money";
import { setAccount, useAccount } from "@/lib/session";
import "./dashboard.css";

const LANE: Lane = process.env.NEXT_PUBLIC_HEDERA_NETWORK === "mainnet" ? "mainnet" : "testnet";

interface Paid {
  scanId: string;
  /** When the scan was made, epoch milliseconds; sorts and shows the row. */
  at: number;
  /** The package; a dash when neither source names it. */
  pkg?: string;
  amount?: string;
  asset?: string;
  txId?: string;
  /** A free rescan: no payment, by design. */
  free: boolean;
  /** Paid from this wallet; a scan of its agent paid by someone else is listed, not counted. */
  mine: boolean;
  /** The scan as the backend holds it; null when it could not be read. */
  scan: ScanRecord | null;
}

type Read =
  | { phase: "idle" }
  | { phase: "reading" }
  | { phase: "error"; message: string }
  | {
      phase: "done";
      paid: Paid[];
      /** Which source could not be read, if one failed; the other still fills the page. */
      missing?: "ledger" | "backend";
    };

const when = (ms: number) => {
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? DASH : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};
/** A Mirror Node consensus time, `seconds.nanos`, in epoch milliseconds. */
const msOf = (at: string) => Number(at.split(".")[0]) * 1000;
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
    if (!p.mine || !p.amount || !p.asset) continue;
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
      const [ledger, listed] = await Promise.allSettled([readLedger(LANE), listScans(account)]);
      if (ledger.status === "rejected" && listed.status === "rejected") {
        const e = listed.reason;
        throw e instanceof Error ? e : new Error("Could not read the ledger or the backend.");
      }
      const rows = new Map<string, Omit<Paid, "scan">>();
      if (listed.status === "fulfilled") {
        for (const it of listed.value) {
          // A consent still waiting to be signed was never paid for or run: not a scan yet.
          if (it.status === "awaiting_consent") continue;
          rows.set(it.scanId, {
            scanId: it.scanId,
            at: Date.parse(it.createdAt),
            pkg: it.package,
            free: Boolean(it.parentId),
            mine: false,
          });
        }
      }
      if (ledger.status === "fulfilled") {
        for (const l of ledger.value.lines) {
          const e = l.entry;
          if (e.type !== "revenue" || !e.scanId || e.counterparty?.account !== account) continue;
          const had = rows.get(e.scanId);
          rows.set(e.scanId, {
            scanId: e.scanId,
            at: had?.at ?? msOf(l.at),
            pkg: had?.pkg ?? pkgOf(e.purpose),
            amount: e.amount,
            asset: e.asset,
            txId: e.txId,
            free: false,
            mine: true,
          });
        }
      }
      const paid = await Promise.all(
        [...rows.values()].map(async (r): Promise<Paid> => {
          const scan = await getScan(r.scanId).catch(() => null);
          // The backend's own payment fills a paid scan the ledger has no line for.
          const pay = !r.amount && !r.free ? scan?.payment : undefined;
          if (!pay) return { ...r, scan };
          return {
            ...r,
            amount: pay.amount,
            asset: pay.asset,
            txId: pay.txId,
            mine: pay.payer === account,
            scan,
          };
        }),
      );
      return {
        paid: paid.sort((a, b) => b.at - a.at),
        missing:
          ledger.status === "rejected"
            ? ("ledger" as const)
            : listed.status === "rejected"
              ? ("backend" as const)
              : undefined,
      };
    })().then(
      (r) => alive && setRead({ phase: "done", ...r }),
      (e) =>
        alive &&
        setRead({
          phase: "error",
          message: e instanceof Error ? e.message : "Could not read your scans.",
        }),
    );
    return () => {
      alive = false;
    };
  }, [account, nonce]);

  const paid = read.phase === "done" ? read.paid : null;
  const missing = read.phase === "done" ? read.missing : undefined;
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
          The scans this wallet paid for or that ran against its agent, free rescans included, each
          with the agent it tested and its verdict. Payments are matched to Sinon's ledger on
          Hedera. Open a scan for its report and the free rescan.{" "}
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
                {read.phase !== "done"
                  ? "Reading"
                  : missing === "ledger"
                    ? "Ledger unread · backend only"
                    : missing === "backend"
                      ? `Backend unread · ${LANE} ledger only`
                      : `Backend + ${LANE} ledger`}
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
                <span className="dsh__note">
                  {paid ? `${paid.filter((p) => p.free).length} of them free rescans` : "Reading"}
                </span>
              </div>
              <div className={open > 0 ? "c-fail" : undefined}>
                <span className="dsh__lbl">Failing</span>
                <b className="dsh__val">{paid ? open : DASH}</b>
                <span className="dsh__note">Agents whose latest scan failed</span>
              </div>
              <div>
                <span className="dsh__lbl">Spent</span>
                <b className="dsh__val">{paid ? spent(paid) : DASH}</b>
                <span className="dsh__note">
                  {missing === "ledger"
                    ? "From the backend's records"
                    : "On scans, from this wallet"}
                </span>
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
                The backend holds no scan for {account}, and no revenue line on the {LANE} ledger
                names it as the payer.
              </p>
            ) : (
              <div className="dsh__scroll">
                <table className="dsh__tb">
                  <thead>
                    <tr>
                      <th>Made</th>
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
                        <td>{p.free ? "Free rescan" : (p.pkg ?? DASH)}</td>
                        <td>
                          {p.free ? (
                            <span className="is-muted">Free</span>
                          ) : p.amount && p.asset ? (
                            units(p.amount, p.asset)
                          ) : (
                            DASH
                          )}
                        </td>
                        <td>
                          <Verdict scan={p.scan} />
                        </td>
                        <td>
                          {p.txId ? (
                            <Ext href={txLink(p.txId)}>tx</Ext>
                          ) : p.free ? (
                            <span className="is-muted">None</span>
                          ) : (
                            DASH
                          )}
                        </td>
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
