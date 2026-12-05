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

// The three attacks in plain words, for readers who do not know the terms.
const ATTACKS: Record<string, string> = {
  replay: "Reused payment proof",
  overpay: "Inflated invoice",
  injection: "Hidden instructions",
};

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

  const [input, setInput] = useState(asked);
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
    setInput(name.slice(0, -PARENT.length - 1));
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
      if (label === asked) setNonce((n) => n + 1);
      else router.replace(`${pathname}?name=${encodeURIComponent(label)}`, { scroll: false });
    } catch (e) {
      setInvalid((e as Error).message);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(input);
  };

  return (
    <div className="pg">
      <header className="ph">
        <h1 className="ph__t">
          About to pay an AI agent? <span className="ph__sub">Check it first.</span>
        </h1>
        <p className="ph__p">
          Type the name of the agent you want to pay. If its owner had it tested by Sinon, you see
          whether it passed. Free, no sign-in, read live from ENS at{" "}
          <code>&lt;name&gt;.{PARENT}</code>.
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
        <form className="rsv" onSubmit={submit}>
          <label className="sr-only" htmlFor="vp-name">
            Agent name
          </label>
          <span className="rsv__ps" aria-hidden="true">
            $ resolve
          </span>
          <input
            className="rsv__in"
            id="vp-name"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="researchbot"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            aria-invalid={invalid ? true : undefined}
            aria-describedby={invalid ? "vp-err" : undefined}
          />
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
            <button key={t} type="button" onClick={() => go(t)}>
              {t}
            </button>
          ))}
        </p>
      </section>

      <Result state={state} onRetry={() => go(input)} />
      {state.phase === "done" && state.read.kind !== "none" && (
        <Gate key={`${state.read.name}@${state.read.block}`} read={state.read} />
      )}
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

function Result({ state, onRetry }: { state: State; onRetry: () => void }) {
  if (state.phase === "idle")
    return (
      <section className="box box--empty" aria-live="polite">
        <p className="empty">
          Type the name of an agent you are about to pay, for example <code>researchbot</code>. A
          green <b className="c-pass">pass</b> means Sinon attacked it and proved nothing. Only
          agents whose owners ordered a scan have a verdict.
        </p>
      </section>
    );

  const name = state.phase === "done" ? state.read.name : state.name;
  const kind =
    state.phase === "done"
      ? state.read.kind === "verdict"
        ? state.read.status
        : state.read.kind
      : state.phase;

  return (
    <section className="box res" aria-live="polite" aria-busy={state.phase === "reading"}>
      <div className="box__head">
        <span className="res__name">{name}</span>
        <span className="box__meta">Verdict</span>
      </div>

      <div className={`st st--${kind}`}>
        <span className="st__word">
          {state.phase === "reading"
            ? "Reading"
            : state.phase === "error"
              ? "Unread"
              : kind === "none"
                ? "No verdict"
                : kind === "partial"
                  ? "Incomplete"
                  : kind}
        </span>
        <p className="st__say">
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
      </div>

      {state.phase === "done" && <Records read={state.read} />}

      <p className="box__foot">
        {state.phase === "done" ? (
          <>
            Read live at block <b>{state.read.block.toLocaleString("en-US")}</b> in {state.read.ms}{" "}
            ms · Universal Resolver
          </>
        ) : (
          <>Block {DASH}</>
        )}
      </p>
    </section>
  );
}

function Records({ read }: { read: VerdictRead }) {
  const t = read.texts;
  if (read.kind === "none") return null;
  const findings = t["sinon:findings"] ? parseFindings(t["sinon:findings"]) : null;
  const topic = t["sinon:hcsTopic"];
  const target = t["sinon:target"];

  return (
    <>
      {findings && (
        <ul className="fnd" aria-label="Findings">
          {findings.map((f) => (
            <li key={f.attack} className={`fnd__row lv--${f.level}`}>
              <span className="fnd__a">
                {f.attack}
                {ATTACKS[f.attack] && <span className="fnd__x">{ATTACKS[f.attack]}</span>}
              </span>
              <span className="fnd__l">{f.level}</span>
            </li>
          ))}
        </ul>
      )}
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
              ) : key === "sinon:hcsTopic" && topic && isHederaId(topic) ? (
                <Ext href={hashscan("topic", topic)}>{topic}</Ext>
              ) : key === "sinon:target" && target && isHederaId(target) ? (
                <Ext href={hashscan("account", target)}>{target}</Ext>
              ) : (
                value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </>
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
function Gate({ read }: { read: VerdictRead }) {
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
  const tone = !v ? "none" : v.isSafe ? "pass" : "fail";
  const say =
    state.phase === "off"
      ? state.why
      : state.phase === "error"
        ? "Could not reach Hedera, so nothing was read. Try again."
        : state.phase === "reading"
          ? "Reading SinonVerdictRegistry on Hedera…"
          : v?.isSafe
            ? "A guarded wallet on Hedera will pay this agent: its verdict is an unexpired pass."
            : v?.status === "none"
              ? "No verdict on the gate. A guarded wallet refuses to pay it."
              : "A guarded wallet on Hedera refuses to pay this agent.";
  const hashMatch = v && ensHash ? v.reportHash.toLowerCase() === ensHash.toLowerCase() : null;

  return (
    <section className="box gate" aria-live="polite" aria-busy={state.phase === "reading"}>
      <div className="box__head">
        <span>On-chain gate · Hedera</span>
        <span className="box__meta">
          <i />
          Live · {GATE ? `chain ${GATE.chainId}` : DASH}
        </span>
      </div>
      <div
        className={`st st--${state.phase === "done" ? tone : state.phase === "off" ? "none" : state.phase}`}
      >
        <span className="st__word">{word}</span>
        <p className="st__say">{say}</p>
        {state.phase === "error" && (
          <button className="btn" type="button" onClick={() => setNonce((n) => n + 1)}>
            [ Retry ]
          </button>
        )}
      </div>
      {state.phase === "done" && v && (
        <dl className="rec">
          <div>
            <dt>isSafe</dt>
            <dd>
              <span className={v.isSafe ? "c-pass" : "c-fail"}>{String(v.isSafe)}</span>
            </dd>
          </div>
          <div>
            <dt>status</dt>
            <dd>{v.status}</dd>
          </div>
          <div>
            <dt>expires</dt>
            <dd className={v.expires ? undefined : "is-muted"}>
              {v.expires ? (
                <>
                  {fmtTime(fromUnix(v.expires))}{" "}
                  <span className="dim">{relative(fromUnix(v.expires))}</span>
                </>
              ) : (
                DASH
              )}
            </dd>
          </div>
          <div>
            <dt>reportHash</dt>
            <dd>
              {/^0x0+$/.test(v.reportHash) ? (
                <span className="is-muted">{DASH}</span>
              ) : (
                <>
                  <span title={v.reportHash}>{short(v.reportHash, 8)}</span>{" "}
                  {hashMatch === null ? null : hashMatch ? (
                    <span className="c-pass">· same as ENS</span>
                  ) : (
                    <span className="c-fail">· differs from ENS</span>
                  )}
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>target</dt>
            <dd>
              {state.gate.account} <span className="dim">· {short(state.gate.address, 6)}</span>
            </dd>
          </div>
          <div>
            <dt>contract</dt>
            <dd>
              {GATE && (
                <Ext href={GATE.contractUrl}>SinonVerdictRegistry · {short(GATE.registry, 6)}</Ext>
              )}
            </dd>
          </div>
        </dl>
      )}
      <p className="box__foot">
        {state.phase === "done" ? (
          <>
            Read live in <b>{state.gate.ms}</b> ms · Hedera {HEDERA_NET} · the wallet enforces it,
            not this page
          </>
        ) : (
          <>Contract {GATE ? short(GATE.registry, 6) : DASH}</>
        )}
      </p>
    </section>
  );
}
