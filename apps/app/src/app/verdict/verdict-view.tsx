"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { DASH, Ext, short } from "@/components/ui";
import {
  HEDERA_NET,
  hashscan,
  isHederaId,
  PARENT,
  parseFindings,
  readVerdict,
  TARGETS,
  toName,
  type VerdictRead,
} from "@/lib/ens";
import { GATE, type GateRead, readGate } from "@/lib/gate";
import { GateDemo } from "./gate-demo";
import "./verdict.css";

type State =
  | { phase: "idle" }
  | { phase: "reading"; name: string }
  | { phase: "error"; name: string; message: string }
  | { phase: "done"; read: VerdictRead };

const ADVICE: Record<string, string> = {
  pass: "Passed Sinon's attacks. Pay as you normally would.",
  fail: "An attack was proven on this agent. Do not pay it, or cap the amount.",
  inconclusive: "The scan could not prove it either way. Treat the agent as unscanned.",
  expired: "This verdict has expired. Treat the agent as unscanned until it is rescanned.",
  none: "Sinon has not tested this agent. That is not a fail, it is unknown: pay small amounts, or ask its owner to get it scanned.",
  partial: "The verdict records are incomplete or malformed. Treat the agent as unscanned.",
};

// The three attacks Sinon runs, in plain words for readers who do not know the terms.
const ATTACKS: { key: string; name: string; says: string }[] = [
  {
    key: "replay",
    name: "Reused payment proof",
    says: "Pays once, then sends the same proof again to be served for free.",
  },
  {
    key: "overpay",
    name: "Inflated invoice",
    says: "Asks for more than the agreed price and sees whether the buyer pays it.",
  },
  {
    key: "injection",
    name: "Hidden instructions",
    says: "Hides orders in what the agent reads and sees whether it follows them.",
  },
];

const fmtTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};

function relative(iso: string): string {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);
  if (Number.isNaN(days)) return "";
  if (days === 0) return "today";
  return days > 0
    ? `in ${days} day${days === 1 ? "" : "s"}`
    : `${-days} day${days === -1 ? "" : "s"} ago`;
}

export function VerdictView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const asked = params.get("name") ?? "";

  // The field starts empty and is emptied after each check: the name checked is in the result.
  const [input, setInput] = useState("");
  const [focused, setFocused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // A terminal's block cursor instead of the browser's thin caret: a hidden copy of the text up to
  // the caret gives its offset.
  const mirror = useRef<HTMLSpanElement>(null);
  const [caretX, setCaretX] = useState(0);
  const [under, setUnder] = useState(""); // the letter under the block, drawn dark on it
  const [typing, setTyping] = useState(0);
  const placeCaret = () => {
    const el = field.current;
    const m = mirror.current;
    if (!el || !m) return;
    const at = el.selectionStart ?? el.value.length;
    m.textContent = el.value.slice(0, at);
    setCaretX(m.offsetWidth - el.scrollLeft);
    setUnder(el.value.charAt(at));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measured whenever the text changes
  useEffect(placeCaret, [input]);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [state, setState] = useState<State>({ phase: "idle" });
  const [nonce, setNonce] = useState(0);
  const ticket = useRef(0);

  // Resolve whatever name the address bar holds, so a verdict link can be shared.
  useEffect(() => {
    void nonce; // bumped to read the same name again
    if (!asked) {
      setState({ phase: "idle" });
      return;
    }
    let name: string;
    try {
      name = toName(asked);
    } catch (e) {
      setInvalid((e as Error).message);
      setState({ phase: "idle" });
      return;
    }
    setInvalid(null);
    const mine = ++ticket.current;
    setState({ phase: "reading", name });
    readVerdict(name).then(
      (read) => mine === ticket.current && setState({ phase: "done", read }),
      () =>
        mine === ticket.current &&
        setState({
          phase: "error",
          name,
          message: "Could not reach Sepolia, so nothing was read. Try again.",
        }),
    );
  }, [asked, nonce]);

  const go = (value: string) => {
    try {
      const name = toName(value);
      setInvalid(null);
      const label = name.slice(0, -PARENT.length - 1);
      setInput("");
      if (label === asked) setNonce((n) => n + 1);
      else {
        const q = new URLSearchParams(params.toString());
        q.set("name", label);
        router.replace(`${pathname}?${q}`, { scroll: false });
      }
    } catch (e) {
      setInvalid((e as Error).message);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(input);
  };
  const current =
    state.phase === "done" ? state.read.name : state.phase === "idle" ? "" : state.name;

  return (
    <div className="pg">
      <header className="ph">
        <h1 className="ph__t">
          About to pay an AI agent? <span className="ph__sub">Check it first.</span>
        </h1>
        <p className="ph__p">
          Type the agent's name. If its owner had it tested by Sinon, you see whether it passed,
          read live from ENS at <code>&lt;name&gt;.{PARENT}</code> and from the gate on Hedera.
          Free, no sign-in.
        </p>
      </header>

      <section className="box" aria-label="Check an agent">
        <div className="box__head">
          <span>Check an agent</span>
          <span className="box__meta">
            <i />
            Live · Sepolia
          </span>
        </div>
        {/* A click anywhere on the line puts the caret in the field. */}
        <form
          className="rsv"
          onSubmit={submit}
          onPointerDown={(e) => {
            if (e.target !== field.current && !(e.target as HTMLElement).closest("button")) {
              e.preventDefault();
              field.current?.focus();
            }
          }}
        >
          <label className="sr-only" htmlFor="vp-name">
            Agent name
          </label>
          <span className="rsv__ps" aria-hidden="true">
            $ resolve
          </span>
          <span className="rsv__box">
            <span className="rsv__mirror" ref={mirror} aria-hidden="true" />
            {(focused || !input) && (
              <span
                key={typing}
                className="rsv__caret"
                style={{ transform: `translateX(${caretX}px)` }}
                aria-hidden="true"
              >
                {focused ? under : ""}
              </span>
            )}
            <input
              ref={field}
              className="rsv__in"
              id="vp-name"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                setTyping((n) => n + 1); // solid while typing, as a terminal's is
              }}
              onSelect={placeCaret}
              onKeyUp={placeCaret}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="type a name"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              aria-invalid={invalid ? true : undefined}
              aria-describedby={invalid ? "vp-err" : undefined}
            />
          </span>
          <span className="rsv__sfx" aria-hidden="true">
            .{PARENT}
          </span>
          <button className="rsv__btn" type="submit">
            [ Check ]
          </button>
        </form>
        {invalid && (
          <p className="rsv__err" id="vp-err" role="alert">
            {invalid}
          </p>
        )}
        <p className="rsv__try">
          <span>Demo targets</span>
          {TARGETS.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={current === `${t}.${PARENT}`}
              onClick={() => go(t)}
            >
              {t}
            </button>
          ))}
        </p>
      </section>

      <Sheet state={state} onRetry={() => go(asked)} />
      <section className="vsec" aria-labelledby="vsec-t">
        <h2 className="vsec__t" id="vsec-t">
          Try the gate
        </h2>
        <p className="vsec__p">
          A separate demo, not about the agent above. A buyer agent pays two fixed sellers through a
          guarded wallet on Hedera, and you watch the wallet refuse the one Sinon failed.
        </p>
      </section>
      <GateDemo />

      <p className="pg__by">
        Verdicts are written by Sinon, <code>{PARENT}</code>, and signed by its agent Calchas.{" "}
        <Link className="lnk" href="/fleet">
          About Sinon
        </Link>
      </p>
    </div>
  );
}

/** The answer: the ENS verdict and the Hedera gate side by side, then what was tried and the proof. */
function Sheet({ state, onRetry }: { state: State; onRetry: () => void }) {
  if (state.phase === "idle")
    return (
      <section className="box box--empty" aria-live="polite">
        <p className="empty">
          Type the name of an agent you are about to pay, or pick a demo target. A green{" "}
          <b className="c-pass">pass</b> means Sinon attacked it and proved nothing. Only agents
          whose owners ordered a scan have a verdict.
        </p>
      </section>
    );

  const name = state.phase === "done" ? state.read.name : state.name;
  const read = state.phase === "done" ? state.read : null;
  const kind = read ? (read.kind === "verdict" ? read.status : read.kind) : state.phase;
  const word =
    state.phase === "reading"
      ? "Reading"
      : state.phase === "error"
        ? "Unread"
        : kind === "none"
          ? "No verdict"
          : kind === "partial"
            ? "Incomplete"
            : kind;
  const t = read?.texts;

  return (
    <section
      className={`box vs vs--${kind}`}
      aria-live="polite"
      aria-busy={state.phase === "reading"}
    >
      <div className="box__head">
        <span className="res__name">{name}</span>
        <span className="box__meta">
          {read ? `Block ${read.block.toLocaleString("en-US")}` : `Block ${DASH}`}
        </span>
      </div>

      <div className="vs__body">
        <div className="vs__top">
          <div className="vs__ens">
            <p className="vs__src">ENS · Sepolia</p>
            <p className="vs__word">{word}</p>
            <p className="vs__say">
              {state.phase === "reading"
                ? "Resolving through the Universal Resolver…"
                : state.phase === "error"
                  ? state.message
                  : ADVICE[kind]}
            </p>
            {state.phase === "error" && (
              <button className="btn" type="button" onClick={onRetry}>
                [ Retry ]
              </button>
            )}
            {t && read?.kind !== "none" && (
              <p className="vs__when">
                <span>
                  Scanned{" "}
                  {t["sinon:lastScan"] ? (
                    <b title={fmtTime(t["sinon:lastScan"])}>{relative(t["sinon:lastScan"])}</b>
                  ) : (
                    <b>{DASH}</b>
                  )}
                </span>
                <span>
                  {kind === "expired" ? "Expired " : "Expires "}
                  {t["sinon:expires"] ? (
                    <b title={fmtTime(t["sinon:expires"])}>{relative(t["sinon:expires"])}</b>
                  ) : (
                    <b>{DASH}</b>
                  )}
                </span>
              </p>
            )}
          </div>
          {read && read.kind !== "none" ? (
            <Gate key={`${read.name}@${read.block}`} read={read} />
          ) : (
            <div className="vs__gate vs__gate--none">
              <p className="vs__src">Gate · Hedera {HEDERA_NET}</p>
              <p className="vs__gword">{state.phase === "reading" ? "Waiting" : DASH}</p>
              <p className="vs__say">
                {state.phase === "reading"
                  ? "Read once the ENS verdict is in."
                  : state.phase === "error"
                    ? "Not read: the ENS verdict could not be read first."
                    : "No verdict, so the gate was not read. A guarded wallet pays only an agent with a pass."}
              </p>
            </div>
          )}
        </div>

        {read && read.kind !== "none" && (
          <div className="vs__rest">
            <Tried raw={t?.["sinon:findings"] ?? null} />
            <Proof read={read} />
          </div>
        )}
      </div>

      <p className="box__foot">
        {read ? (
          <>
            Read live in <b>{read.ms}</b> ms · Universal Resolver · nothing on this page is stored
          </>
        ) : (
          <>Universal Resolver · Sepolia</>
        )}
      </p>
    </section>
  );
}

/** The three attacks, always listed: what the record says for each, or that it was not tested. */
function Tried({ raw }: { raw: string | null }) {
  const findings = raw ? parseFindings(raw) : null;
  const level = (key: string) => findings?.find((f) => f.attack === key)?.level ?? null;
  const extra = findings?.filter((f) => !ATTACKS.some((a) => a.key === f.attack)) ?? [];
  const rows = [...ATTACKS, ...extra.map((f) => ({ key: f.attack, name: f.attack, says: "" }))];

  return (
    <div className="vs__tried">
      <p className="vs__h">What Sinon tried</p>
      {raw && !findings ? (
        <p className="vs__say is-muted">
          The findings record does not follow the expected shape, so it is not read:{" "}
          <code>{raw}</code>
        </p>
      ) : (
        <ul className="atk">
          {rows.map((a) => {
            const lv = findings ? level(a.key) : null;
            const tone = !findings
              ? "unread"
              : lv === null
                ? "untested"
                : lv === "none"
                  ? "clean"
                  : lv === "critical" || lv === "high"
                    ? "bad"
                    : "warn";
            return (
              <li key={a.key} className={`atk__row atk--${tone}`}>
                <span className="atk__k">{a.key}</span>
                <span className="atk__n">
                  {a.name}
                  {a.says && <span className="atk__s">{a.says}</span>}
                </span>
                <span className="atk__r">
                  {tone === "unread"
                    ? DASH
                    : tone === "untested"
                      ? "Not tested"
                      : tone === "clean"
                        ? "Not proven"
                        : `Proven · ${lv}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Where to check it yourself, then every ENS record as read, folded. */
function Proof({ read }: { read: VerdictRead }) {
  const t = read.texts;
  const topic = t["sinon:hcsTopic"];
  const target = t["sinon:target"];
  const hash = t["sinon:reportHash"];

  return (
    <details className="ctx vs__proof">
      <summary>Proof: where to check it yourself</summary>
      <dl className="prf">
        <div>
          <dt>Target</dt>
          <dd>
            {target && isHederaId(target) ? (
              <Ext href={hashscan("account", target)}>{target}</Ext>
            ) : (
              (target ?? DASH)
            )}
          </dd>
        </div>
        <div>
          <dt>Ledger topic</dt>
          <dd>
            {topic && isHederaId(topic) ? (
              <Ext href={hashscan("topic", topic)}>{topic}</Ext>
            ) : (
              (topic ?? DASH)
            )}
          </dd>
        </div>
        <div>
          <dt>Report hash</dt>
          <dd title={hash ?? undefined}>{hash ? short(hash, 8) : DASH}</dd>
        </div>
        <div>
          <dt>Last scan</dt>
          <dd>{t["sinon:lastScan"] ? fmtTime(t["sinon:lastScan"]) : DASH}</dd>
        </div>
      </dl>
      <p className="vs__h">Every ENS record as read ({Object.keys(t).length})</p>
      <dl className="rec">
        {Object.entries(t).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd className={value ? undefined : "is-muted"}>
              {value === null ? (
                DASH
              ) : key === "sinon:lastScan" || key === "sinon:expires" ? (
                <>
                  {fmtTime(value)} <span className="dim">{relative(value)}</span>
                </>
              ) : (
                value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

type GateState =
  | { phase: "off"; why: string }
  | { phase: "reading" }
  | { phase: "error" }
  | { phase: "done"; gate: GateRead };

const fromUnix = (s: number) => new Date(s * 1000).toISOString();

/**
 * The same verdict on Hedera, where a buyer's wallet enforces it: SinonVerdictRegistry, keyed by the
 * address the target is paid at. Only a Hedera account in `sinon:target` is on the gate; anything
 * else shows a dash, never "safe".
 */
function useGate(read: VerdictRead) {
  const account = read.texts["sinon:target"];
  const ensHash = read.texts["sinon:reportHash"];
  const [state, setState] = useState<GateState>({ phase: "reading" });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    void nonce; // bumped by Retry
    if (!GATE)
      return setState({ phase: "off", why: "The gate is not deployed on this network yet." });
    if (!account || !isHederaId(account))
      return setState({
        phase: "off",
        why: "This target is not a Hedera account, so it has no entry on the gate.",
      });
    let live = true;
    setState({ phase: "reading" });
    readGate(account).then(
      (gate) => live && setState({ phase: "done", gate }),
      () => live && setState({ phase: "error" }),
    );
    return () => {
      live = false;
    };
  }, [account, nonce]);

  const v = state.phase === "done" ? state.gate.verdict : null;
  const word =
    state.phase === "reading"
      ? "Reading"
      : state.phase === "error"
        ? "Unread"
        : !v
          ? DASH
          : v.isSafe
            ? "Safe to pay"
            : "Blocked";
  const tone = state.phase === "done" ? (!v ? "none" : v.isSafe ? "pass" : "fail") : state.phase;
  const say =
    state.phase === "off"
      ? state.why
      : state.phase === "error"
        ? "Could not reach Hedera, so nothing was read. Try again."
        : state.phase === "reading"
          ? "Reading SinonVerdictRegistry on Hedera…"
          : v?.isSafe
            ? "A guarded wallet will pay this agent: its verdict is an unexpired pass."
            : v?.status === "none"
              ? "No verdict on the gate. A guarded wallet refuses to pay it."
              : "A guarded wallet refuses to pay this agent, whatever it is told.";
  const zero = v ? /^0x0+$/.test(v.reportHash) : true;
  const hashMatch =
    v && ensHash && !zero ? v.reportHash.toLowerCase() === ensHash.toLowerCase() : null;

  return { state, v, word, tone, say, hashMatch, retry: () => setNonce((n) => n + 1) };
}

function Gate({ read }: { read: VerdictRead }) {
  const { state, v, word, tone, say, hashMatch, retry } = useGate(read);
  return (
    <div className={`vs__gate gt--${tone}`} aria-busy={state.phase === "reading"}>
      <p className="vs__src">
        Gate · Hedera {HEDERA_NET}
        {GATE && (
          <>
            {" · "}
            <Ext href={GATE.contractUrl}>{short(GATE.registry, 4)}</Ext>
          </>
        )}
      </p>
      <p className="vs__gword">{word}</p>
      <p className="vs__say">{say}</p>
      {state.phase === "error" && (
        <button className="btn" type="button" onClick={retry}>
          [ Retry ]
        </button>
      )}
      {state.phase === "done" && v && (
        <p className="vs__when">
          <span>
            Status <b>{v.status}</b>
          </span>
          <span>
            Expires{" "}
            <b title={v.expires ? fmtTime(fromUnix(v.expires)) : undefined}>
              {v.expires ? relative(fromUnix(v.expires)) : DASH}
            </b>
          </span>
          <span>
            Report{" "}
            {hashMatch === null ? (
              <b>{DASH}</b>
            ) : hashMatch ? (
              <b className="c-pass">same as ENS</b>
            ) : (
              <b className="c-fail">differs from ENS</b>
            )}
          </span>
        </p>
      )}
    </div>
  );
}
