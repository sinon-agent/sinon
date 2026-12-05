"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { DASH, Ext, short } from "@/components/ui";
import { EVM_ADDRESS, EVM_WALLETS, eth, explorer, readEvmBalance } from "@/lib/evm-wallets";
import {
  BOOKS,
  type Lane,
  type Ledger,
  type LedgerLine,
  readBalance,
  readLedger,
  type Totals,
  topicUrl,
  totalsOf,
} from "@/lib/ledger";
import { txLink, units } from "@/lib/money";
import "./treasury.css";

type Read<T> =
  | { phase: "reading" }
  | { phase: "error"; message: string }
  | { phase: "done"; value: T };

const LANES: Lane[] = ["testnet", "mainnet"];

/** Assets by name where Sinon knows them; anything else by its id. */
function assetName(asset: string): string {
  if (asset === "0.0.0") return "HBAR";
  if (asset === BOOKS.testnet.usdc || asset === BOOKS.mainnet.usdc) return "USDC";
  return short(asset, 6);
}
const amount = (v: bigint, asset: string) =>
  v < 0n ? `−${units((-v).toString(), asset)}` : units(v.toString(), asset);

const fmtAt = (at: string) => {
  const d = new Date(Number(at.split(".")[0]) * 1000);
  return Number.isNaN(d.getTime()) ? at : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};

const message = (e: unknown) =>
  e instanceof Error ? e.message : "Could not read the Mirror Node.";

export function TreasuryView() {
  const params = useSearchParams();
  const lane: Lane = params.get("lane") === "mainnet" ? "mainnet" : "testnet";
  const books = BOOKS[lane];

  const [ledger, setLedger] = useState<Read<Ledger>>({ phase: "reading" });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    void nonce; // bumped to read again
    let alive = true;
    setLedger({ phase: "reading" });
    if (!BOOKS[lane].topicId) return;
    readLedger(lane).then(
      (value) => alive && setLedger({ phase: "done", value }),
      (e) => alive && setLedger({ phase: "error", message: message(e) }),
    );
    return () => {
      alive = false;
    };
  }, [lane, nonce]);

  const totals = ledger.phase === "done" ? totalsOf(ledger.value.lines) : null;
  const retry = () => setNonce((n) => n + 1);

  return (
    <div className="pg">
      <header className="ph">
        <h1 className="ph__t">
          Treasury
          <span className="ph__sub">From the ledger on Hedera</span>
        </h1>
        <p className="ph__p">
          Every figure is summed from the messages on Sinon's ledger topic, read from the public
          Mirror Node in your browser. Payments from the team's own accounts are listed but never
          counted as revenue.
        </p>
      </header>

      <nav className="tr__lanes" aria-label="Lane">
        {LANES.map((l) => (
          <Link
            key={l}
            href={l === "testnet" ? "/treasury" : `/treasury?lane=${l}`}
            className={`tr__lane${l === lane ? " is-on" : ""}`}
            aria-current={l === lane ? "page" : undefined}
          >
            {l}
          </Link>
        ))}
      </nav>

      {!books.topicId ? (
        <section className="box box--empty" aria-label="Books">
          <div className="box__head">
            <span>Books · {lane}</span>
          </div>
          <p className="empty">
            The {lane} lane is not live yet: there is no ledger topic to read. It opens once the
            testnet flow is proven end to end.
          </p>
        </section>
      ) : ledger.phase === "reading" ? (
        <section className="box" aria-label="Books">
          <div className="st st--reading">
            <span className="st__word">Reading</span>
            <p className="st__say">
              Reading the ledger topic {books.topicId} from the Mirror Node.
            </p>
          </div>
        </section>
      ) : ledger.phase === "error" ? (
        <section className="box" aria-label="Books">
          <div className="st st--error">
            <span className="st__word">Unread</span>
            <p className="st__say">Could not read the ledger: {ledger.message}</p>
            <button className="btn" type="button" onClick={retry}>
              [ Retry ]
            </button>
          </div>
        </section>
      ) : (
        totals && (
          <>
            <Strip totals={totals} />
            <Books totals={totals} lane={lane} topicId={books.topicId} />
            <PerScan totals={totals} />
          </>
        )
      )}

      <Wallets lane={lane} />

      {totals && <Bridge totals={totals} lane={lane} />}

      {ledger.phase === "done" && books.topicId && (
        <Lines ledger={ledger.value} lane={lane} topicId={books.topicId} />
      )}
    </div>
  );
}

function Cell({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: ReactNode;
  note?: string;
  tone?: string;
}) {
  return (
    <div className={`tr__cell${tone ? ` ${tone}` : ""}`}>
      <span className="tr__lbl">{label}</span>
      <span className="tr__val">{value}</span>
      {note && <span className="tr__note">{note}</span>}
    </div>
  );
}

const noCost = (t: Totals) => t.byAsset.every((a) => a.cost === 0n);

function Strip({ totals }: { totals: Totals }) {
  const capital = totals.byAsset.filter((a) => a.capital > 0n);
  let back: ReactNode = DASH;
  let backNote = "No setup capital line on the ledger yet.";
  if (capital.length > 0 && noCost(totals)) backNote = "No cost line yet, so profit is not known.";
  else if (capital.length > 0) {
    const ok = capital.every((a) => a.revenue - a.cost - a.refund >= a.capital);
    back = ok ? "Yes" : "Not yet";
    backNote = "Profit against the setup capital, per asset.";
  }
  return (
    <section className="box tr__strip" aria-label="Summary">
      <Cell label="Scans paid" value={totals.scans} note="With a counted revenue line." />
      <Cell label="Unique buyers" value={totals.buyers.length} note="Outside accounts that paid." />
      <Cell
        label="Mode"
        value={totals.mode?.entry.mode ?? DASH}
        note={totals.mode ? `Since ${fmtAt(totals.mode.at)}.` : "No mode line on the ledger yet."}
        tone={totals.mode?.entry.mode === "shutdown" ? "c-fail" : undefined}
      />
      <Cell label="Setup capital back" value={back} note={backNote} />
      <Cell
        label="Runway"
        value={DASH}
        note="Needs the Inference Wallet balance and the live inference quote."
      />
    </section>
  );
}

function Books({ totals, lane, topicId }: { totals: Totals; lane: Lane; topicId: string }) {
  const unknown = noCost(totals);
  return (
    <section className="box" aria-label="Books">
      <div className="box__head">
        <span>Books · {lane}</span>
        <span className="box__meta">
          <Ext href={topicUrl(lane, topicId)}>topic {topicId}</Ext>
        </span>
      </div>
      {totals.byAsset.length === 0 ? (
        <p className="tr__none">
          Nothing counted yet. Every line so far was paid by one of the team's own accounts; each
          one is listed under Ledger below.
        </p>
      ) : (
        <div className="tr__scroll">
          <table className="tb">
            <thead>
              <tr>
                <th>Asset</th>
                <th>Revenue</th>
                <th>Cost</th>
                <th>Refund</th>
                <th>Profit</th>
                <th>Setup capital</th>
              </tr>
            </thead>
            <tbody>
              {totals.byAsset.map((a) => {
                const profit = a.revenue - a.cost - a.refund;
                return (
                  <tr key={a.asset}>
                    <th scope="row">{assetName(a.asset)}</th>
                    <td>{amount(a.revenue, a.asset)}</td>
                    <td className={unknown ? "is-muted" : undefined}>
                      {unknown ? DASH : amount(a.cost, a.asset)}
                    </td>
                    <td>{amount(a.refund, a.asset)}</td>
                    <td className={unknown ? "is-muted" : profit < 0n ? "c-fail" : "c-pass"}>
                      {unknown ? DASH : amount(profit, a.asset)}
                    </td>
                    <td>{amount(a.capital, a.asset)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {unknown && totals.byAsset.length > 0 && (
        <p className="box__foot">
          <b>No cost line on the ledger yet.</b> What Sinon paid (target purchases, fees, inference)
          is not recorded yet, so cost and profit are not shown.
        </p>
      )}
    </section>
  );
}

function PerScan({ totals }: { totals: Totals }) {
  const unknown = noCost(totals);
  return (
    <section className="box" aria-label="Per scan">
      <div className="box__head">
        <span>Per scan</span>
        <span className="box__meta">{totals.perScan.length}</span>
      </div>
      {totals.perScan.length === 0 ? (
        <p className="tr__none">No scan paid by an outside account yet.</p>
      ) : (
        <div className="tr__scroll">
          <table className="tb">
            <thead>
              <tr>
                <th>Scan</th>
                <th>Paid for</th>
                <th>Buyer</th>
                <th>Revenue</th>
                <th>Cost</th>
                <th>Profit</th>
              </tr>
            </thead>
            <tbody>
              {totals.perScan.map((s) => {
                const assets = [...new Set([...s.revenue.keys(), ...s.cost.keys()])];
                return (
                  <tr key={s.scanId}>
                    <th scope="row">
                      <Link className="lnk" href={`/scan?id=${s.scanId}`}>
                        {s.scanId}
                      </Link>
                    </th>
                    <td>{s.purpose || DASH}</td>
                    <td>{s.buyer ?? DASH}</td>
                    <td>
                      {assets.map((a) => (
                        <span key={a} className="line">
                          {amount(s.revenue.get(a) ?? 0n, a)} {assetName(a)}
                        </span>
                      ))}
                    </td>
                    <td className={unknown ? "is-muted" : undefined}>
                      {unknown
                        ? DASH
                        : assets.map((a) => (
                            <span key={a} className="line">
                              {amount(s.cost.get(a) ?? 0n, a)} {assetName(a)}
                            </span>
                          ))}
                    </td>
                    <td className={unknown ? "is-muted" : undefined}>
                      {unknown
                        ? DASH
                        : assets.map((a) => {
                            const p = (s.revenue.get(a) ?? 0n) - (s.cost.get(a) ?? 0n);
                            return (
                              <span key={a} className={`line ${p < 0n ? "c-fail" : "c-pass"}`}>
                                {amount(p, a)} {assetName(a)}
                              </span>
                            );
                          })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type Balance = { gas: string; usdc: string | null; zero: boolean };

/** One row per wallet: Hedera accounts from the Mirror Node, EVM wallets from their chain. */
function Wallets({ lane }: { lane: Lane }) {
  const books = BOOKS[lane];
  const evm = EVM_WALLETS[lane];
  const [read, setRead] = useState<Record<string, Read<Balance>>>({});
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    void nonce;
    let alive = true;
    const jobs: [string, () => Promise<Balance>][] = [];
    for (const w of BOOKS[lane].wallets) {
      const account = w.account;
      if (!account) continue;
      jobs.push([
        w.role,
        async () => {
          const b = await readBalance(lane, account);
          return {
            gas: `${units(b.hbar.toString(), "0.0.0")} HBAR`,
            usdc: b.usdc === null ? null : units(b.usdc.toString(), BOOKS[lane].usdc),
            zero: b.hbar === 0n && !b.usdc,
          };
        },
      ]);
    }
    for (const w of EVM_WALLETS[lane])
      jobs.push([
        `${w.role}@${w.chain.id}`,
        async () => {
          const b = await readEvmBalance(w);
          return {
            gas: `${eth(b.eth)} ETH`,
            usdc: b.usdc === null ? null : units(b.usdc.toString(), "usdc"),
            zero: b.eth === 0n && !b.usdc,
          };
        },
      ]);
    setRead(Object.fromEntries(jobs.map(([k]) => [k, { phase: "reading" }])));
    for (const [k, job] of jobs)
      job().then(
        (value) => alive && setRead((r) => ({ ...r, [k]: { phase: "done", value } })),
        (e) => alive && setRead((r) => ({ ...r, [k]: { phase: "error", message: message(e) } })),
      );
    return () => {
      alive = false;
    };
  }, [lane, nonce]);

  const retry = () => setNonce((n) => n + 1);

  return (
    <section className="box" aria-label="Wallets">
      <div className="box__head">
        <span>Wallets · {lane}</span>
        <span className="box__meta">live</span>
      </div>
      <div className="tr__scroll">
        <table className="tb">
          <thead>
            <tr>
              <th>Wallet</th>
              <th>Account</th>
              <th>Gas</th>
              <th>USDC</th>
            </tr>
          </thead>
          <tbody>
            {books.wallets.map((w) => (
              <WalletRow
                key={w.role}
                name={`${w.role} · Hedera`}
                account={
                  w.account ? (
                    <Ext href={`https://hashscan.io/${lane}/account/${w.account}`}>{w.account}</Ext>
                  ) : null
                }
                note={w.note}
                read={w.account ? read[w.role] : undefined}
                onRetry={retry}
              />
            ))}
            {evm.map((w) => (
              <WalletRow
                key={`${w.role}@${w.chain.id}`}
                name={`${w.role} · ${w.chain.name}`}
                account={<Ext href={explorer(w)}>{short(EVM_ADDRESS, 4)}</Ext>}
                note={w.empty}
                read={read[`${w.role}@${w.chain.id}`]}
                onRetry={retry}
                noteWhenZero
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function WalletRow({
  name,
  account,
  note,
  read,
  onRetry,
  noteWhenZero,
}: {
  name: string;
  account: ReactNode;
  note?: string;
  read: Read<Balance> | undefined;
  onRetry: () => void;
  /** The note explains an empty balance rather than a missing account. */
  noteWhenZero?: boolean;
}) {
  const showNote =
    note && (!account || (noteWhenZero && read?.phase === "done" && read.value.zero));
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>
        {account}
        {showNote && <span className={account ? "line is-muted" : "is-muted"}>{note}</span>}
        {!account && !note && DASH}
      </td>
      {read?.phase === "done" ? (
        <>
          <td>{read.value.gas}</td>
          <td>{read.value.usdc ?? <span className="is-muted">not held</span>}</td>
        </>
      ) : read?.phase === "error" ? (
        <td colSpan={2}>
          <span className="c-fail">{DASH} Unread</span>{" "}
          <button className="tr__retry" type="button" onClick={onRetry}>
            Retry
          </button>
        </td>
      ) : (
        <>
          <td className="is-muted">{read ? "…" : DASH}</td>
          <td className="is-muted">{read ? "…" : DASH}</td>
        </>
      )}
    </tr>
  );
}

function Bridge({ totals, lane }: { totals: Totals; lane: Lane }) {
  const last = totals.rebalances.at(-1);
  return (
    <section className="box" aria-label="Bridge">
      <div className="box__head">
        <span>Bridge · Hedera to Base</span>
        <span className="box__meta">
          {totals.rebalances.length} step{totals.rebalances.length === 1 ? "" : "s"}
        </span>
      </div>
      {last ? (
        <dl className="rec">
          <div>
            <dt>Last step</dt>
            <dd>
              {last.entry.purpose} · {fmtAt(last.at)}
              {last.entry.txId && (
                <span className="line">
                  <Ext href={last.entry.explorerUrl ?? txLink(last.entry.txId)}>
                    {last.entry.txId}
                  </Ext>
                </span>
              )}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="tr__none">
          No bridge has run on the {lane} lane. It refills the Inference Wallet from Hedera revenue,
          and each step is written here as a rebalance line.
        </p>
      )}
    </section>
  );
}

const TYPE_TONE: Record<string, string> = { revenue: "c-pass", cost: "c-fail", refund: "c-fail" };

function Lines({ ledger, lane, topicId }: { ledger: Ledger; lane: Lane; topicId: string }) {
  const lines = [...ledger.lines].reverse();
  return (
    <section className="box" aria-label="Ledger lines">
      <div className="box__head">
        <span>Ledger</span>
        <span className="box__meta">
          {ledger.lines.length} line{ledger.lines.length === 1 ? "" : "s"}
          {ledger.skipped > 0 && ` · ${ledger.skipped} unreadable`}
        </span>
      </div>
      {lines.length === 0 ? (
        <p className="tr__none">The topic has no ledger line yet.</p>
      ) : (
        <div className="tr__scroll">
          <table className="tb tb--lines">
            <thead>
              <tr>
                <th>#</th>
                <th>When</th>
                <th>Type</th>
                <th>Purpose</th>
                <th>Amount</th>
                <th>From / to</th>
                <th>Tx</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <LineRow key={l.seq} l={l} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="box__foot">
        Read every message yourself on <Ext href={topicUrl(lane, topicId)}>HashScan</Ext>.{" "}
        {ledger.team ? (
          <>
            Team accounts ({ledger.team.accounts.length}) are read live from{" "}
            <Ext href={topicUrl(lane, ledger.team.topicId)}>registry message {ledger.team.seq}</Ext>
            .
          </>
        ) : (
          <b>The team list could not be read, so no revenue is counted.</b>
        )}
      </p>
    </section>
  );
}

function LineRow({ l }: { l: LedgerLine }) {
  const e = l.entry;
  return (
    <tr className={l.excluded ? "is-team" : undefined}>
      <td>{l.seq}</td>
      <td>{fmtAt(l.at)}</td>
      <td className={TYPE_TONE[e.type]}>{e.type}</td>
      <td>
        {e.purpose}
        {e.scanId && <span className="line dim">{e.scanId}</span>}
      </td>
      <td>{e.asset && e.amount ? `${units(e.amount, e.asset)} ${assetName(e.asset)}` : DASH}</td>
      <td>
        {e.counterparty?.ens ?? e.counterparty?.account ?? DASH}
        {l.excluded && <span className="line tr__team">{l.excluded}</span>}
      </td>
      <td>
        {e.txId ? <Ext href={e.explorerUrl ?? txLink(e.txId)}>{short(e.txId, 6)}</Ext> : DASH}
      </td>
    </tr>
  );
}
