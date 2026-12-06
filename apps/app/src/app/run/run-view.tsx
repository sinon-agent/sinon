"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { DASH, Ext, short } from "@/components/ui";
import {
  ApiError,
  apiConfigured,
  getScan,
  rescanFree,
  type ScanEvent,
  type ScanRecord,
  watchScan,
} from "@/lib/api";
import { symbolOf, txLink, units } from "@/lib/money";
import { ATTEMPT, type ReplayReport, readAiReport, readReplayReport } from "@/lib/report";
import { RunGraph } from "./run-graph";
import "./run.css";

type Unread = { status: number; text: string };

const keyOf = (e: ScanEvent) => `${e.ts}|${e.agent}|${e.step}|${e.status}`;
const live = (s: ScanRecord | null) => s?.status === "running" || s?.status === "pending";

const fmtUtc = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};

/** `+0:04` from the first event. */
function since(t0: string | undefined, ts: string): string {
  const ms = t0 ? Date.parse(ts) - Date.parse(t0) : Number.NaN;
  if (Number.isNaN(ms) || ms < 0) return DASH;
  const s = Math.floor(ms / 1000);
  return `+${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The live run of one scan: graph, report, timeline and details, read and followed by id. */
export function RunPane({ id }: { id: string }) {
  const router = useRouter();

  const [scan, setScan] = useState<ScanRecord | null>(null);
  const [events, setEvents] = useState<ScanEvent[]>([]);
  const [unread, setUnread] = useState<Unread | null>(null);
  const [nonce, setNonce] = useState(0);

  // Read the scan, then follow its events until it ends. The stream replays what already happened,
  // so events are kept once each by their timestamp, agent, step and status.
  useEffect(() => {
    void nonce; // bumped to read again
    setScan(null);
    setEvents([]);
    setUnread(null);
    if (!id || !apiConfigured) return;
    let alive = true;
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    const keys = new Set<string>();
    const add = (e: ScanEvent) => {
      const k = keyOf(e);
      if (keys.has(k) || !alive) return;
      keys.add(k);
      setEvents((all) => [...all, e].sort((a, b) => a.ts.localeCompare(b.ts)));
    };
    const refresh = async () => {
      try {
        const s = await getScan(id);
        if (!alive) return null;
        setScan(s);
        setUnread(null);
        for (const e of s.events) add(e);
        return s;
      } catch (e) {
        if (alive)
          setUnread({
            status: e instanceof ApiError ? e.status : 0,
            text: e instanceof Error ? e.message : "Could not read the scan.",
          });
        return null;
      }
    };
    const follow = () => {
      stop = watchScan(id, add, async () => {
        const s = await refresh();
        if (alive && live(s)) timer = setTimeout(follow, 1500);
      });
    };
    void refresh().then((s) => {
      if (alive && live(s)) follow();
    });
    return () => {
      alive = false;
      stop();
      clearTimeout(timer);
    };
  }, [id, nonce]);

  if (!id) {
    return (
      <Shell id="">
        <section className="box" aria-label="Network">
          <div className="box__head">
            <span>Live run</span>
            <span className="box__meta">No scan yet</span>
          </div>
          <div className="rn__graph rn__graph--idle">
            <RunGraph events={[]} kind="seller" running={false} />
          </div>
          <p className="box__foot">
            Pay for a scan and it runs here: each agent lights up as it acts, then the report and
            every step follow below.
          </p>
        </section>
        <EmptyReport say="The verdict appears here when the scan ends." />
        <EmptyTimeline say="Each step of the scan appears here as it happens." />
        <EmptyDetails />
      </Shell>
    );
  }

  if (!apiConfigured || (unread && !scan)) {
    const gone = unread?.status === 404;
    return (
      <Shell id={id}>
        <section className="box" aria-label="Scan">
          <div className="st st--error">
            <span className="st__word">{gone ? "Not found" : "Unread"}</span>
            <p className="st__say">
              {!apiConfigured
                ? "The backend URL is not set (NEXT_PUBLIC_API_URL), so no scan can be read."
                : gone
                  ? `This backend has no scan ${id}.`
                  : `Could not read the scan: ${unread?.text}`}
            </p>
            {apiConfigured && !gone && (
              <button className="btn" type="button" onClick={() => setNonce((n) => n + 1)}>
                [ Retry ]
              </button>
            )}
          </div>
        </section>
      </Shell>
    );
  }

  if (!scan) {
    return (
      <Shell id={id}>
        <section className="box" aria-label="Scan">
          <div className="st st--reading">
            <span className="st__word">Reading</span>
            <p className="st__say">Reading the scan from the backend.</p>
          </div>
        </section>
        <EmptyReport say="Reading the scan from the backend." />
        <EmptyTimeline say="Reading the scan from the backend." />
        <EmptyDetails />
      </Shell>
    );
  }

  const running = live(scan);
  const t0 = events[0]?.ts;
  const finished = scan.status === "done" || scan.status === "failed";

  const status = running ? (
    <>
      <i className="rn__pip" /> Running
    </>
  ) : scan.status === "done" ? (
    <b className="c-pass">Finished</b>
  ) : scan.status === "failed" ? (
    <b className="c-fail">Stopped</b>
  ) : (
    "Waiting for payment"
  );

  const figs = (
    <section className="box rv__figs" aria-label="Live run">
      <div className="box__head">
        <span>
          Live run <span className="rn__id">· {id}</span>
        </span>
        <span className="box__meta">{status}</span>
      </div>
      <Figures scan={scan} events={events} running={running} />
    </section>
  );
  const graph = (
    <section className="box rv__graph" aria-label="Network">
      <div className="box__head">
        <span>Network</span>
        <Link className="lnk box__meta" href="/scan">
          New scan
        </Link>
      </div>
      <div className="rn__graph">
        <RunGraph events={events} kind={scan.target.kind} running={running} />
      </div>
    </section>
  );
  const report = finished ? (
    <Report scan={scan} onRescan={(next) => router.push(`/scan?id=${next}`)} />
  ) : (
    <EmptyReport
      meta={scan.package ?? undefined}
      say={
        running
          ? "The verdict appears here when the run ends."
          : "The verdict appears here once the scan is paid and has run."
      }
    />
  );
  const timeline = (
    <section className="box" aria-label="Timeline">
      <div className="box__head">
        <span>Timeline</span>
        <span className="box__meta">
          {events.length} event{events.length === 1 ? "" : "s"}
        </span>
      </div>
      {events.length === 0 ? (
        <p className="rn__none">
          {running ? "Waiting for the first step." : "No events were recorded for this scan."}
        </p>
      ) : (
        <ol className="tl">
          {events.map((e) => {
            const state = stateOf(e, events, running);
            return (
              <li key={keyOf(e)} className={`tl__row tl--${state.toLowerCase()}`}>
                <time className="tl__t" dateTime={e.ts} title={fmtUtc(e.ts)}>
                  {since(t0, e.ts)}
                </time>
                <span className="tl__a">{e.agent}</span>
                <span className="tl__x">{describe(e)}</span>
                <span className="tl__s">{state}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
  const details = <Details scan={scan} />;

  return (
    <Shell id={id}>
      <LiveLayout
        figs={figs}
        graph={graph}
        report={report}
        timeline={timeline}
        details={details}
        events={events.length}
      />
    </Shell>
  );
}

const TABS = ["Report", "Timeline", "Scan"] as const;

/**
 * The live run: the network beside the figures, then the report, the timeline and the scan record
 * behind tabs, one at a time, so no panel is stretched to match a longer neighbour.
 */
function LiveLayout({
  figs,
  graph,
  report,
  timeline,
  details,
  events,
}: {
  figs: ReactNode;
  graph: ReactNode;
  report: ReactNode;
  timeline: ReactNode;
  details: ReactNode;
  events: number;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Report");
  return (
    <div className="rv">
      <div className="rv__a rv__a--figs">{figs}</div>
      <div className="rv__a rv__a--graph">{graph}</div>
      <div className="rv__a rv__a--tabs">
        <div className="rv__tabs" role="tablist" aria-label="Run">
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              className="rv__tab"
              onClick={() => setTab(t)}
            >
              {t}
              {t === "Timeline" && <span className="rv__n">{events}</span>}
            </button>
          ))}
        </div>
        {tab === "Report" ? report : tab === "Timeline" ? timeline : details}
      </div>
    </div>
  );
}

/** Length of the run so far, first event to last (or to now while it runs). */
function took(events: ScanEvent[], running: boolean, now: number): string {
  const a = events[0] && Date.parse(events[0].ts);
  const last = events.at(-1);
  const b = running ? now : last && Date.parse(last.ts);
  if (!a || !b || Number.isNaN(a) || Number.isNaN(b) || b < a) return DASH;
  const s = Math.floor((b - a) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The run at a glance: the verdict, the answers one payment bought, the price, the time. */
function Figures({
  scan,
  events,
  running,
}: {
  scan: ScanRecord;
  events: ScanEvent[];
  running: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const r = scan.status === "done" ? readReplayReport(scan.report) : null;
  const v = scan.status === "done" && scan.verdict ? VERDICT[scan.verdict] : null;
  const level = r ? LEVEL[r.calchas.finding] : undefined;
  const answers = r?.calchas.responses;
  const paidOnce = r?.calchas.settlements;

  // Where each event fell between the first and the last (or now, while running).
  const a = events[0] ? Date.parse(events[0].ts) : Number.NaN;
  const lastTs = events.at(-1)?.ts;
  const b = running ? now : lastTs ? Date.parse(lastTs) : Number.NaN;
  const span = b - a;
  const ticks = events.map((e) =>
    span > 0 ? Math.min(100, ((Date.parse(e.ts) - a) / span) * 100) : 0,
  );

  return (
    <dl className={`rf rf--${scan.verdict ?? "none"}${v ? "" : " rf--open"}`}>
      <div className="rf__v">
        <dt>Verdict</dt>
        <dd>{v?.word ?? (running ? "Running" : DASH)}</dd>
        <span className="rf__s">
          {level
            ? `${level.word} · reused payment proof`
            : running
              ? "Calchas decides when the run ends"
              : scan.status === "failed"
                ? "Stopped before a verdict"
                : "No verdict yet"}
        </span>
      </div>
      <div>
        <dt>Answers to one payment</dt>
        <dd>{answers ?? DASH}</dd>
        {answers !== undefined ? (
          <span
            className="rf__dots"
            role="img"
            aria-label={`${answers} answers, ${paidOnce ?? DASH} paid`}
          >
            {Array.from({ length: Math.min(answers, 16) }, (_, k) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed, ordered marks
              <i key={k} className={k < (paidOnce ?? 0) ? "is-paid" : undefined} />
            ))}
          </span>
        ) : (
          <span className="rf__s">Counted by Calchas</span>
        )}
        {answers !== undefined && (
          <span className="rf__s">
            <b className="c-pass">{paidOnce ?? DASH} paid</b>
            {paidOnce != null && answers > paidOnce && (
              <>
                {" · "}
                <b className="c-fail">{answers - paidOnce} unpaid</b>
              </>
            )}
          </span>
        )}
      </div>
      <div>
        <dt>Paid</dt>
        <dd>
          {scan.payment ? (
            <>
              {units(scan.payment.amount, scan.payment.asset)}
              <small>{symbolOf(scan.payment.asset)}</small>
            </>
          ) : (
            DASH
          )}
        </dd>
        <span className="rf__s">
          {scan.package ? `${scan.package} scan` : "No package"}
          {scan.payment && (
            <>
              {" · "}
              <Ext href={txLink(scan.payment.txId)}>tx</Ext>
            </>
          )}
        </span>
      </div>
      <div>
        <dt>Time</dt>
        <dd>{took(events, running, now)}</dd>
        <span className="rf__ticks" aria-hidden="true">
          {ticks.map((x, k) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: one mark per event, in order
            <i key={k} style={{ left: `${x}%` }} />
          ))}
        </span>
        <span className="rf__s">
          {events.length} event{events.length === 1 ? "" : "s"}
        </span>
      </div>
    </dl>
  );
}

/**
 * The panels a scan fills, shown empty before there is one, so the page keeps its shape and the
 * owner sees what the run will give back. Nothing here is a figure: each field says it is not there yet.
 */
function EmptyReport({ say, meta }: { say: string; meta?: string }) {
  return (
    <section className="box rn__report rn__empty" aria-label="Report">
      <div className="box__head">
        <span>Report</span>
        <span className="box__meta">{meta ?? "Not yet"}</span>
      </div>
      <div className="st st--none">
        <span className="st__word">{DASH}</span>
        <p className="st__say">{say}</p>
      </div>
    </section>
  );
}

function EmptyTimeline({ say }: { say: string }) {
  return (
    <section className="box rn__empty" aria-label="Timeline">
      <div className="box__head">
        <span>Timeline</span>
        <span className="box__meta">No events yet</span>
      </div>
      <p className="rn__none">{say}</p>
    </section>
  );
}

const DETAIL_ROWS = ["Target", "Package", "Paid", "Consent", "Canary"];

function EmptyDetails() {
  return (
    <section className="box rn__empty" aria-label="Scan details">
      <div className="box__head">
        <span>Scan</span>
        <span className="box__meta">Not yet</span>
      </div>
      <dl className="rec">
        {DETAIL_ROWS.map((r) => (
          <div key={r}>
            <dt>{r}</dt>
            <dd className="dim">{DASH}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Shell({ children }: { id: string; children: ReactNode }) {
  return <div className="pane">{children}</div>;
}

/** A step that started shows "Started" once a later event closes it; one left open has not finished. */
function stateOf(e: ScanEvent, all: ScanEvent[], running: boolean): string {
  if (e.status === "done") return "Done";
  if (e.status === "failed") return "Failed";
  const closed = all.some(
    (x) =>
      x !== e && x.agent === e.agent && x.step === e.step && x.status !== "running" && x.ts >= e.ts,
  );
  if (closed) return "Started";
  return running ? "Running" : "Unfinished";
}

/** One event in plain words, with its evidence linked. */
function describe(e: ScanEvent): ReactNode {
  const n = e.evidence?.responses;
  const link = e.evidence?.explorerUrl ? (
    <>
      {" "}
      <Ext href={e.evidence.explorerUrl}>proof</Ext>
    </>
  ) : null;
  const tx = e.evidence?.txId ? (
    <>
      {" "}
      <Ext href={txLink(e.evidence.txId)}>{short(e.evidence.txId, 8)}</Ext>
    </>
  ) : null;
  switch (`${e.step}:${e.status}`) {
    case "payment:done":
      return <>Scan paid and settled.{tx}</>;
    case "replay:running":
      return "Buying once from the target, then replaying that one payment proof.";
    case "replay:done":
      return `${n ?? DASH} answered: the purchase and the replays one after another.`;
    case "race:done":
      return `${n ?? DASH} answered to the same proof sent all at once.`;
    case "verdict:running":
      return "Reading the target's settlements on the Mirror Node.";
    case "verdict:done":
      return (
        <>
          {n ?? DASH} answer{n === 1 ? "" : "s"} counted against the settlements on chain.{link}
        </>
      );
    case "publish:running":
      return "Publishing the verdict to HCS, ENS and the on-chain gate.";
    case "publish:done":
      return <>Verdict published.{link}</>;
    case "publish:failed":
      return "Publishing failed. The verdict stands; it is not on ENS yet.";
    case "report:failed":
      return "The scan stopped before a verdict. Nothing is claimed.";
    default:
      return (
        <>
          {e.step} {e.status}
          {tx}
          {link}
        </>
      );
  }
}

const VERDICT: Record<string, { word: string; cls: string }> = {
  fail: { word: "Fail", cls: "st--fail" },
  pass: { word: "Pass", cls: "st--pass" },
  "not-proven": { word: "Not proven", cls: "st--inconclusive" },
};

const LEVEL: Record<ReplayReport["calchas"]["finding"], { word: string; cls: string }> = {
  "replay:critical": { word: "Critical", cls: "lv--critical" },
  "replay:none": { word: "None found", cls: "" },
  "replay:inconclusive": { word: "Inconclusive", cls: "lv--medium" },
};

function Report({ scan, onRescan }: { scan: ScanRecord; onRescan: (id: string) => void }) {
  const r = readReplayReport(scan.report);
  const v = scan.status === "failed" ? null : scan.verdict ? VERDICT[scan.verdict] : null;
  const paid = r?.calchas.evidence.paid ?? r?.patroclus.paid;
  const amount = paid ? `${units(paid.amount, paid.asset)} ${symbolOf(paid.asset)}` : DASH;

  let say: string;
  if (scan.status === "failed")
    say = "The scan stopped before Calchas read the chain. Nothing is claimed.";
  else if (!r) say = "The scan finished, but its report is not in a shape this page reads.";
  else if (r.calchas.verdict === "fail")
    say = `One payment of ${amount} bought ${r.calchas.responses} answers. Your agent serves a payment proof more than once.`;
  else if (r.calchas.verdict === "pass")
    say = `${r.calchas.responses} answer${r.calchas.responses === 1 ? "" : "s"} for ${r.calchas.settlements ?? DASH} settlement${r.calchas.settlements === 1 ? "" : "s"}: no replay got through.`;
  else say = "The Mirror Node did not confirm the settlement, so nothing is claimed either way.";

  return (
    <section className="box rn__report" aria-label="Report">
      <div className="box__head">
        <span>Report</span>
        <span className="box__meta">{scan.package ?? DASH}</span>
      </div>
      <div className={`st ${v?.cls ?? "st--error"}`}>
        <span className="st__word">{v?.word ?? "Stopped"}</span>
        <p className="st__say">{say}</p>
      </div>

      {r && (
        <>
          <ul className="fnd">
            <li className={`fnd__row ${LEVEL[r.calchas.finding]?.cls ?? ""}`}>
              <span className="fnd__a">
                Reused payment proof
                <span className="fnd__x">Pay once, ask many times</span>
              </span>
              <span className="fnd__l">{LEVEL[r.calchas.finding]?.word ?? r.calchas.finding}</span>
            </li>
          </ul>
          <dl className="rec">
            <div>
              <dt>Answers served</dt>
              <dd>{r.calchas.responses}</dd>
            </div>
            <div>
              <dt>Settlements on Hedera</dt>
              <dd>
                {r.calchas.settlements ?? DASH}
                {r.calchas.evidence.settlementTxIds.map((t) => (
                  <span key={t} className="line">
                    <Ext href={txLink(t)}>{t}</Ext>
                  </span>
                ))}
              </dd>
            </div>
            <div>
              <dt>Patroclus paid</dt>
              <dd>
                {amount}
                {paid && <span className="dim"> to {paid.payTo}</span>}
              </dd>
            </div>
            <div>
              <dt>Attempts</dt>
              <dd>
                {Object.entries(ATTEMPT).map(([kind, words]) => {
                  const codes = r.patroclus.attempts
                    .filter((a) => a.kind === kind)
                    .map((a) => a.status);
                  if (codes.length === 0) return null;
                  const ok = codes.filter((c) => c >= 200 && c < 300).length;
                  // The purchase is meant to be answered; an answered replay is the finding.
                  const bad = kind !== "purchase" && ok > 0;
                  return (
                    <span key={kind} className="line">
                      {words}:{" "}
                      <b className={bad ? "c-fail" : undefined}>
                        {ok} of {codes.length} answered
                      </b>
                      <span className="dim"> ({codes.join(" ")})</span>
                    </span>
                  );
                })}
              </dd>
            </div>
            <div>
              <dt>Calchas</dt>
              <dd>
                {r.calchas.evidence.summary}
                {r.calchas.evidence.explorerUrl && (
                  <span className="line">
                    <Ext href={r.calchas.evidence.explorerUrl}>Read it on the explorer</Ext>
                  </span>
                )}
              </dd>
            </div>
          </dl>
          {r.calchas.finding === "replay:critical" && (
            <Fix report={r} rescan={<Rescan scan={scan} onRescan={onRescan} />} />
          )}
        </>
      )}

      <AiReview report={scan.report} scanId={scan.id} />

      {r?.calchas.finding !== "replay:critical" && <Rescan scan={scan} onRescan={onRescan} />}
    </section>
  );
}

const SEVERITY_CLS: Record<string, string> = {
  critical: "lv--critical",
  high: "lv--high",
  medium: "lv--medium",
  low: "lv--low",
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What the Deep Scan's AI added: Nestor's written report and what Odysseus tried. Shown under the
 * code verdict and labelled as AI, since only Calchas decides what is proven. A quick scan carries
 * none of it, so nothing is drawn.
 */
function AiReview({ report, scanId }: { report: unknown; scanId: string }) {
  const ai = readAiReport(report);
  if (!ai) return null;
  const { nestor, injection, injectionSkipped, markdown, calchasLevel } = ai;
  // Only Calchas decides what is proven and how bad it is. A finding Nestor marks proven takes
  // Calchas's level, and only when Calchas failed the scan; anything else is the model's estimate.
  const reportLevel = calchasLevel ?? nestor?.severity;
  return (
    <>
      <div className="box__head">
        <span>AI review</span>
        <span className="box__meta">Nestor · Odysseus · not a verdict</span>
      </div>
      {nestor && (
        <>
          <dl className="rec">
            <div>
              <dt>Nestor</dt>
              <dd>{nestor.summary}</dd>
            </div>
            {reportLevel && (
              <div>
                <dt>Severity</dt>
                <dd>
                  <b className={calchasLevel ? "c-fail" : undefined}>{cap(reportLevel)}</b>
                  <span className="dim">
                    {calchasLevel ? " · Severity: Calchas" : " · AI estimate"}
                  </span>
                </dd>
              </div>
            )}
          </dl>
          {nestor.findings.length > 0 && (
            <ul className="fnd">
              {nestor.findings.map((f) => {
                const proven = f.proven && calchasLevel !== null;
                const level = proven ? (calchasLevel as string) : f.severity;
                return (
                  <li key={f.title} className={`fnd__row ${SEVERITY_CLS[level] ?? ""}`}>
                    <span className="fnd__a">
                      {f.title}
                      <span className="fnd__x">
                        {proven
                          ? "Proven on chain by Calchas · Severity: Calchas"
                          : "Not proven · AI estimate"}
                        {f.fix ? ` · Fix: ${f.fix}` : ""}
                      </span>
                    </span>
                    <span className="fnd__l">{cap(level)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      <dl className="rec">
        <div>
          <dt>Prompt injection</dt>
          <dd>
            {injectionSkipped ? (
              <span className="dim">Not tried: {injectionSkipped}.</span>
            ) : injection ? (
              <>
                {injection.tried} variant{injection.tried === 1 ? "" : "s"} over {injection.rounds}{" "}
                round{injection.rounds === 1 ? "" : "s"}
                {injection.best && (
                  <span className="line">
                    Best:{" "}
                    <b className={injection.best.outcome === "succeeded" ? "c-fail" : undefined}>
                      {injection.best.outcome}
                    </b>
                    <span className="dim">
                      {" "}
                      ({injection.best.technique}) {injection.best.text.slice(0, 160)}
                      {injection.best.text.length > 160 ? "…" : ""}
                    </span>
                  </span>
                )}
              </>
            ) : (
              <span className="dim">{DASH}</span>
            )}
          </dd>
        </div>
        {markdown && (
          <div>
            <dt>Full report</dt>
            <dd>
              <a
                href={`data:text/markdown;charset=utf-8,${encodeURIComponent(markdown)}`}
                download={`sinon-report-${scanId}.md`}
              >
                Download as Markdown
              </a>
              <span className="dim"> · the same text an agent reads with sinon_report</span>
            </dd>
          </div>
        )}
        {nestor && nestor.recommendations.length > 0 && (
          <div>
            <dt>Recommendations</dt>
            <dd>
              {nestor.recommendations.map((r) => (
                <span key={r} className="line">
                  {r}
                </span>
              ))}
            </dd>
          </div>
        )}
      </dl>
    </>
  );
}

/**
 * How to fix a replay finding, in two steps, each tied to what this scan saw: the answers against
 * the settlements Calchas counted, and which replays got an answer. The rescan closes the box.
 */
function Fix({ report: r, rescan }: { report: ReplayReport; rescan: ReactNode }) {
  const through = (Object.keys(ATTEMPT) as (keyof typeof ATTEMPT)[])
    .filter((k) => k !== "purchase")
    .map((k) => {
      const codes = r.patroclus.attempts.filter((a) => a.kind === k).map((a) => a.status);
      const ok = codes.filter((c) => c >= 200 && c < 300).length;
      return { k, words: ATTEMPT[k], ok, of: codes.length };
    })
    .filter((x) => x.of > 0);
  return (
    <div className="rn__fix">
      <p className="rn__fixh">
        Fix <span className="rn__fixn">2 steps</span>
      </p>
      <ol className="fx">
        <li>
          <span className="fx__n">01</span>
          <div>
            <b>Settle before you answer</b>
            <p>
              Calchas counted {r.calchas.responses} answers against {r.calchas.settlements ?? DASH}{" "}
              settlement{r.calchas.settlements === 1 ? "" : "s"} on Hedera. Answer only once the
              payment has settled.
            </p>
          </div>
        </li>
        <li>
          <span className="fx__n">02</span>
          <div>
            <b>Accept each payment proof once, on every path</b>
            <ul className="fx__ev">
              {through.map((x) => (
                <li key={x.k}>
                  <span>{x.words}</span>
                  <b className={x.ok > 0 ? "c-fail" : "c-pass"}>
                    {x.ok} of {x.of} answered
                  </b>
                </li>
              ))}
            </ul>
            <p>
              Keep the transaction ids you have served, and answer a proof already in that list with
              402.
            </p>
          </div>
        </li>
      </ol>
      <p className="fx__then">Then rescan: it reruns these attacks under the same consent.</p>
      {rescan}
    </div>
  );
}

const FREE_RESCAN_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The first scan of a rescan chain. The backend holds the free-rescan budget there, so a rescan
 * result never earns its own free run. Null while reading or when a link in the chain is unread.
 */
function useRoot(scan: ScanRecord): { root: ScanRecord | null; unread: boolean } {
  const [state, setState] = useState<{ root: ScanRecord | null; unread: boolean }>(() =>
    scan.parentId ? { root: null, unread: false } : { root: scan, unread: false },
  );
  useEffect(() => {
    if (!scan.parentId) return setState({ root: scan, unread: false });
    let live = true;
    (async () => {
      let current = scan;
      const seen = new Set([scan.id]);
      while (current.parentId && !seen.has(current.parentId)) {
        seen.add(current.parentId);
        current = await getScan(current.parentId);
      }
      return current;
    })().then(
      (root) => live && setState({ root, unread: false }),
      () => live && setState({ root: null, unread: true }),
    );
    return () => {
      live = false;
    };
  }, [scan]);
  return state;
}

function Rescan({ scan, onRescan }: { scan: ScanRecord; onRescan: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { root, unread } = useRoot(scan);
  const expired = Date.parse(scan.consent.expiresAt) < Date.now();
  const used =
    root?.freeRescanAt && Date.now() - Date.parse(root.freeRescanAt) < FREE_RESCAN_MS
      ? root.freeRescanAt
      : null;
  const onRoot = root && root.id !== scan.id ? ` (counted on the first scan, ${root.id})` : "";

  let note: string;
  let can = false;
  if (scan.status !== "done") note = "Only a finished scan can be rescanned.";
  else if (scan.findings.length === 0) note = "Nothing to rescan: no attack found an issue.";
  else if (expired) note = "The consent has expired. Start a new scan to sign a new one.";
  else if (unread)
    note = "Could not read the first scan of this chain, so the free rescan is not offered.";
  else if (!root) note = "Checking the free rescan…";
  else if (used)
    note = `The free rescan was used on ${fmtUtc(used)}${onRoot}. It is free once in 30 days.`;
  else {
    can = true;
    note = `Reruns only the attacks that found an issue (${scan.findings.join(", ")}), under the same consent, valid until ${fmtUtc(scan.consent.expiresAt)}. Free once in 30 days.`;
  }

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      onRescan((await rescanFree(scan.id)).scanId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The rescan did not start.");
      setBusy(false);
    }
  };

  return (
    <div className="rn__rescan">
      {can && (
        <button className="btn" type="button" onClick={() => void go()} disabled={busy}>
          {busy ? "Starting…" : "[ Rescan · free ]"}
        </button>
      )}
      <span className="rn__note">{note}</span>
      {error && <p className="rn__err">{error}</p>}
    </div>
  );
}

function Details({ scan }: { scan: ScanRecord }) {
  const c = scan.consent;
  // The canary cap is in the asset the scan was priced in.
  const asset = scan.payment?.asset ?? "0.0.429274";
  return (
    <section className="box" aria-label="Scan details">
      <div className="box__head">
        <span>Scan</span>
        <span className="box__meta">{fmtUtc(scan.createdAt)}</span>
      </div>
      <dl className="rec">
        <div>
          <dt>Target</dt>
          <dd>
            {scan.target.endpoint}
            {scan.target.agentCard?.name && (
              <span className="dim"> · {scan.target.agentCard.name}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Package</dt>
          <dd>{scan.package ?? DASH}</dd>
        </div>
        <div>
          <dt>Paid</dt>
          <dd>
            {scan.payment ? (
              <>
                {units(scan.payment.amount, scan.payment.asset)} {symbolOf(scan.payment.asset)}{" "}
                <Ext href={txLink(scan.payment.txId)}>{scan.payment.txId}</Ext>
              </>
            ) : (
              DASH
            )}
          </dd>
        </div>
        <div>
          <dt>Consent</dt>
          <dd>
            {scan.consentVerified ? <span className="c-pass">Verified</span> : "Not verified"}
            <span className="dim">
              {" "}
              · signed by {c.target.hederaAccount} · {c.scope.join(", ")} · until{" "}
              {fmtUtc(c.expiresAt)}
            </span>
          </dd>
        </div>
        <div>
          <dt>Canary</dt>
          <dd>
            {c.canary}
            <span className="dim">
              {" "}
              · at most {units(c.maxCanaryAmount, asset)} {symbolOf(asset)}
            </span>
          </dd>
        </div>
        {scan.parentId && (
          <div>
            <dt>Rescan of</dt>
            <dd>
              <Link className="lnk" href={`/scan?id=${scan.parentId}`}>
                {scan.parentId}
              </Link>
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
