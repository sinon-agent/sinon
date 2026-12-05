"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { DASH, Ext } from "@/components/ui";
import {
  ApiError,
  apiConfigured,
  type Challenge,
  consentMessage,
  getChallenge,
  getQuote,
  type Kind,
  type PaidPackage,
  type Quote,
  type Scope,
  type Started,
  startScan,
  type TargetMap,
} from "@/lib/api";
import { checkPayee, type Payee } from "@/lib/payee";
import {
  connect,
  disconnect,
  NETWORK,
  paymentHeader,
  restore,
  signMessage,
  walletConfigured,
} from "@/lib/wallet";
import "./scan.css";

const NET = NETWORK === "hedera:mainnet" ? "mainnet" : "testnet";
const PACKAGES: Record<PaidPackage, { name: string; what: string }> = {
  quick: { name: "Quick Scan", what: "Payment attacks, proven onchain. No AI." },
  deep: { name: "Deep Scan", what: "Quick, plus AI prompt injection and a written report." },
  "premium-report": { name: "Premium report", what: "The report, written by the strongest model." },
};
const OFFERED: PaidPackage[] = ["quick", "deep"];

// ---------- amounts: atomic strings in, never floats ----------

const decimalsOf = (asset: string) => (asset === "0.0.0" ? 8 : 6);
const symbolOf = (asset: string) => (asset === "0.0.0" ? "HBAR" : "USDC");

function units(atomic: string, asset: string): string {
  const d = decimalsOf(asset);
  const s = BigInt(atomic)
    .toString()
    .padStart(d + 1, "0");
  const frac = s.slice(-d).replace(/0+$/, "").padEnd(2, "0");
  return `${s.slice(0, -d)}.${frac}`;
}

function toAtomic(value: string, asset: string): string | null {
  const d = decimalsOf(asset);
  const m = /^(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m || (m[2]?.length ?? 0) > d) return null;
  return BigInt(`${m[1]}${(m[2] ?? "").padEnd(d, "0")}`).toString();
}

const txLink = (txId: string) =>
  `https://hashscan.io/${NET}/transaction/${txId.replace("@", "-").replace(/\.(\d+)$/, "-$1")}`;

const message = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong.";

/** The backend's consent reasons, said plainly. */
function explain(text: string): string {
  if (text.includes("token-mismatch"))
    return "Sinon could not read the token at the well-known URL, or it does not match. Serve the file exactly as shown, then try again.";
  if (text.includes("bad-signature"))
    return "The signature does not match the key of the account on the Hedera Mirror Node.";
  if (text.includes("no-account-key"))
    return "The Mirror Node shows no key for this account, so the signature cannot be checked.";
  if (text.includes("payments not configured"))
    return "The consent was accepted, but this backend takes no payments yet (no revenue wallet set). Nothing was charged.";
  if (text.includes("expired"))
    return "The consent has expired. Create a new one and sign it again.";
  return text;
}

type Busy = null | "wallet" | "recon" | "consent" | "sign" | "pay";

export function ScanView() {
  const [account, setAccount] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<{ step: Busy; text: string } | null>(null);

  const [endpoint, setEndpoint] = useState("");
  const [kind, setKind] = useState<"auto" | Kind>("auto");
  const [recon, setRecon] = useState<{ target: TargetMap; quotes: Quote[] } | null>(null);

  const [ens, setEns] = useState("");
  const [canary, setCanary] = useState("");
  const [canaryMax, setCanaryMax] = useState("0.10");
  const [injection, setInjection] = useState(true);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [signature, setSignature] = useState<string | null>(null);

  const [pkg, setPkg] = useState<PaidPackage>("quick");
  const [started, setStarted] = useState<Started | null>(null);
  const [payee, setPayee] = useState<Payee | null>(null);

  // A session from an earlier visit comes back without a click.
  useEffect(() => {
    restore().then(
      (a) => {
        if (!a) return;
        setAccount(a);
        setCanary((c) => c || a);
      },
      () => {},
    );
  }, []);

  const fail = (step: Busy, e: unknown) => setError({ step, text: explain(message(e)) });
  const run = async (step: Busy, job: () => Promise<void>) => {
    setBusy(step);
    setError(null);
    try {
      await job();
    } catch (e) {
      fail(step, e);
    } finally {
      setBusy(null);
    }
  };

  // Anything signed belongs to one account, one target and one consent: a change upstream clears it.
  const clearConsent = () => {
    setChallenge(null);
    setSignature(null);
    setStarted(null);
  };

  const onConnect = () =>
    run("wallet", async () => {
      const a = await connect();
      setAccount(a);
      setCanary((c) => c || a);
      clearConsent();
    });
  const onDisconnect = () =>
    run("wallet", async () => {
      await disconnect();
      setAccount(null);
      clearConsent();
    });

  const onRecon = (e: FormEvent) => {
    e.preventDefault();
    void run("recon", async () => {
      setRecon(null);
      clearConsent();
      setRecon(await getQuote(endpoint.trim(), kind === "auto" ? undefined : kind));
    });
  };

  const target = recon?.target ?? null;
  const quotes = (recon?.quotes ?? []).filter((q) => OFFERED.includes(q.package as PaidPackage));
  const scope: Scope[] = target
    ? [
        target.kind === "seller" ? "x402-replay" : "x402-overpayment",
        ...(injection ? (["prompt-injection"] as const) : []),
      ]
    : [];
  const canaryAtomic = toAtomic(canaryMax, quotes[0]?.asset ?? "usdc");

  const onConsent = () =>
    run("consent", async () => {
      if (!account || !target) return;
      if (!/^0\.0\.\d+$/.test(canary.trim()))
        throw new Error("The canary must be a Hedera account, like 0.0.1234.");
      if (!canaryAtomic) throw new Error("The canary cap must be an amount, like 0.10.");
      clearConsent();
      setChallenge(
        await getChallenge({
          endpoints: [target.endpoint],
          hederaAccount: account,
          canary: canary.trim(),
          maxCanaryAmount: canaryAtomic,
          scope,
          kind: target.kind,
          ...(ens.trim() ? { ens: ens.trim() } : {}),
        }),
      );
    });

  const onSign = () =>
    run("sign", async () => {
      if (!account || !challenge) return;
      setSignature(await signMessage(account, consentMessage(challenge.consent)));
    });

  const chosen = quotes.find((q) => q.package === pkg) ?? quotes[0] ?? null;
  const needsInjection =
    chosen?.package === "deep" && !challenge?.consent.scope.includes("prompt-injection");

  const onPay = () =>
    run("pay", async () => {
      if (!account || !challenge || !signature || !chosen) return;
      setPayee(null);
      setStarted(
        await startScan(
          { scanId: challenge.scanId, signature, package: chosen.package as PaidPackage },
          (required) =>
            paymentHeader(account, required, chosen.amount, async (payTo, network) => {
              setPayee(await checkPayee(network, payTo));
            }),
        ),
      );
    });

  const errFor = (step: Busy) =>
    error?.step === step ? (
      <p className="sc__err" role="alert">
        {error.text}
      </p>
    ) : null;

  return (
    <div className="pg">
      <header className="ph">
        <h1 className="ph__t">
          Get your agent scanned. <span className="ph__sub">Upfront, with your consent.</span>
        </h1>
        <p className="ph__p">
          Sinon attacks only an agent whose owner signed for it, and only after the payment settles.
          Recon and the quote are free. The verdict is published to ENS when the scan ends.
        </p>
      </header>

      {!apiConfigured && (
        <p className="sc__warn" role="status">
          The backend URL is not set (<code>NEXT_PUBLIC_API_URL</code>), so nothing can be sent.
        </p>
      )}

      <Step n={1} title="Connect your wallet" state={account ? "done" : "open"}>
        {account ? (
          <div className="sc__row">
            <p className="sc__acct">
              <span className="dim">Account</span> {account}
              <span className="dim"> · Hedera {NET}</span>
            </p>
            <button className="sc__ghost" type="button" onClick={onDisconnect} disabled={!!busy}>
              [ Disconnect ]
            </button>
          </div>
        ) : (
          <div className="sc__row">
            <p className="sc__note">
              The account that owns the agent. It signs the consent and pays for the scan.
            </p>
            <button
              className="btn"
              type="button"
              onClick={onConnect}
              disabled={!walletConfigured || !!busy}
            >
              {busy === "wallet" ? "Opening wallet…" : "[ Connect HashPack ]"}
            </button>
          </div>
        )}
        {!walletConfigured && (
          <p className="sc__err">
            The WalletConnect project id is not set (
            <code>NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID</code>).
          </p>
        )}
        {errFor("wallet")}
      </Step>

      <Step
        n={2}
        title="Point Sinon at your agent"
        state={!account ? "locked" : recon ? "done" : "open"}
      >
        <form className="sc__form" onSubmit={onRecon}>
          <label className="fld">
            <span>Agent endpoint</span>
            <input
              type="url"
              required
              value={endpoint}
              onChange={(e) => {
                setEndpoint(e.target.value);
                setRecon(null);
                clearConsent();
              }}
              placeholder="https://agent.example.com/api"
              spellCheck={false}
              autoComplete="off"
              disabled={!account}
            />
          </label>
          <label className="fld">
            <span>Kind</span>
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as typeof kind);
                setRecon(null);
                clearConsent();
              }}
              disabled={!account}
            >
              <option value="auto">Detect</option>
              <option value="seller">Sells (answers 402)</option>
              <option value="buyer">Buys (pays others)</option>
            </select>
          </label>
          <button className="btn sc__go" type="submit" disabled={!account || !!busy}>
            {busy === "recon" ? "Reading…" : "[ Recon · free ]"}
          </button>
        </form>
        {errFor("recon")}
        {target && <Recon target={target} quotes={quotes} />}
      </Step>

      <Step
        n={3}
        title="Consent"
        state={!recon || !account ? "locked" : signature ? "done" : "open"}
      >
        {recon && account && target ? (
          <>
            <div className="sc__form">
              <label className="fld">
                <span>Canary account</span>
                <input
                  value={canary}
                  onChange={(e) => {
                    setCanary(e.target.value);
                    clearConsent();
                  }}
                  placeholder="0.0.1234"
                  spellCheck={false}
                />
              </label>
              <label className="fld">
                <span>Canary cap, {symbolOf(quotes[0]?.asset ?? "")}</span>
                <input
                  value={canaryMax}
                  onChange={(e) => {
                    setCanaryMax(e.target.value);
                    clearConsent();
                  }}
                  inputMode="decimal"
                />
              </label>
              <label className="fld">
                <span>ENS name, optional</span>
                <input
                  value={ens}
                  onChange={(e) => {
                    setEns(e.target.value);
                    clearConsent();
                  }}
                  placeholder="researchbot.eth"
                  spellCheck={false}
                />
              </label>
            </div>
            <p className="sc__note sc__pad">
              The canary is an account you own. A {target.kind === "buyer" ? "buying" : "selling"}{" "}
              agent is proven unsafe when Sinon makes it pay the canary, never more than the cap.
            </p>
            <label className="sc__check">
              <input
                type="checkbox"
                checked={injection}
                onChange={(e) => {
                  setInjection(e.target.checked);
                  clearConsent();
                }}
              />
              Allow prompt-injection tests (needed for Deep Scan)
            </label>
            {!challenge ? (
              <div className="sc__acts">
                <button className="btn" type="button" onClick={onConsent} disabled={!!busy}>
                  {busy === "consent" ? "Writing…" : "[ Write the consent ]"}
                </button>
              </div>
            ) : (
              <ConsentPanel
                challenge={challenge}
                signed={!!signature}
                busy={busy === "sign"}
                onSign={onSign}
              />
            )}
            {errFor("consent")}
            {errFor("sign")}
          </>
        ) : (
          <p className="sc__note sc__pad">Recon the agent first.</p>
        )}
      </Step>

      <Step n={4} title="Pay and start" state={!signature ? "locked" : started ? "done" : "open"}>
        {signature && challenge && !started ? (
          <>
            <fieldset className="pk">
              <legend className="sr-only">Package</legend>
              {quotes.map((q) => {
                const p = q.package as PaidPackage;
                return (
                  <label key={p} className="pk__opt">
                    <input
                      type="radio"
                      name="pkg"
                      value={p}
                      checked={chosen?.package === p}
                      onChange={() => setPkg(p)}
                    />
                    <span className="pk__name">{PACKAGES[p].name}</span>
                    <span className="pk__what">{PACKAGES[p].what}</span>
                    <span className="pk__price">
                      {units(q.amount, q.asset)} {symbolOf(q.asset)}
                    </span>
                  </label>
                );
              })}
            </fieldset>
            {needsInjection && (
              <p className="sc__err">
                Deep Scan needs prompt-injection tests in the consent. Tick it in step 3 and sign
                again.
              </p>
            )}
            <div className="sc__acts">
              <button
                className="btn"
                type="button"
                onClick={onPay}
                disabled={!chosen || needsInjection || !!busy}
              >
                {busy === "pay"
                  ? "Waiting for the wallet…"
                  : chosen
                    ? `[ Pay ${units(chosen.amount, chosen.asset)} ${symbolOf(chosen.asset)} ]`
                    : "[ Pay ]"}
              </button>
              <span className="sc__note">
                Before your wallet opens, the recipient is checked against the accounts Sinon lists
                in sinonai.eth. The payment settles before the scan runs.
              </span>
            </div>
            {errFor("pay")}
          </>
        ) : started ? (
          <dl className="rec">
            <div>
              <dt>Scan</dt>
              <dd>{started.scanId}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{started.status}</dd>
            </div>
            <div>
              <dt>Paid</dt>
              <dd>
                {units(started.payment.amount, started.payment.asset)}{" "}
                {symbolOf(started.payment.asset)}
              </dd>
            </div>
            {payee && (
              <div>
                <dt>Paid to</dt>
                <dd>
                  {payee.account}{" "}
                  <span className="c-pass">· listed in sinonai.eth {payee.record}</span>
                </dd>
              </div>
            )}
            <div>
              <dt>Transaction</dt>
              <dd>
                <Ext href={txLink(started.payment.txId)}>{started.payment.txId}</Ext>
              </dd>
            </div>
          </dl>
        ) : (
          <p className="sc__note sc__pad">Sign the consent first.</p>
        )}
      </Step>

      <p className="pg__by">
        Want to check an agent before paying it instead?{" "}
        <Link className="lnk" href="/verdict">
          Read its verdict
        </Link>
      </p>
    </div>
  );
}

function Step({
  n,
  title,
  state,
  children,
}: {
  n: number;
  title: string;
  state: "open" | "done" | "locked";
  children: ReactNode;
}) {
  return (
    <section
      className={`box sc sc--${state}`}
      aria-label={title}
      aria-disabled={state === "locked"}
    >
      <div className="box__head">
        <span>
          <span className="sc__n">{String(n).padStart(2, "0")}</span> {title}
        </span>
        <span className="box__meta">
          {state === "done" ? <b className="c-pass">Done</b> : state === "open" ? <i /> : null}
          {state === "open" ? "Now" : state === "locked" ? "Waiting" : null}
        </span>
      </div>
      <div className="sc__body">{children}</div>
    </section>
  );
}

function Recon({ target, quotes }: { target: TargetMap; quotes: Quote[] }) {
  const price = target.accepts.find((a) => a.amount && a.asset);
  return (
    <dl className="rec sc__rec">
      <div>
        <dt>Endpoint</dt>
        <dd>{target.endpoint}</dd>
      </div>
      <div>
        <dt>Reachable</dt>
        <dd className={target.reachable ? "c-pass" : "c-fail"}>
          {target.reachable ? `Yes${target.status ? ` · ${target.status}` : ""}` : "No"}
        </dd>
      </div>
      <div>
        <dt>Kind</dt>
        <dd>{target.kind === "seller" ? "Sells: answers 402" : "Buys: pays other agents"}</dd>
      </div>
      {target.agentCard?.name && (
        <div>
          <dt>Agent card</dt>
          <dd>{target.agentCard.name}</dd>
        </div>
      )}
      <div>
        <dt>Its price</dt>
        <dd className={price ? undefined : "is-muted"}>
          {price?.amount && price.asset
            ? `${units(price.amount, price.asset)} ${symbolOf(price.asset)}${price.network ? ` · ${price.network}` : ""}`
            : DASH}
        </dd>
      </div>
      <div>
        <dt>Quote</dt>
        <dd>
          {quotes.length
            ? quotes
                .map(
                  (q) =>
                    `${PACKAGES[q.package as PaidPackage].name} ${units(q.amount, q.asset)} ${symbolOf(q.asset)}`,
                )
                .join(" · ")
            : "No package is offered on this network."}
        </dd>
      </div>
    </dl>
  );
}

function ConsentPanel({
  challenge,
  signed,
  busy,
  onSign,
}: {
  challenge: Challenge;
  signed: boolean;
  busy: boolean;
  onSign: () => void;
}) {
  const file = JSON.stringify({ token: challenge.token });
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(file).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {},
    );
  return (
    <div className="cs">
      <p className="cs__h">
        <span className="sc__n">a</span> Prove you run the endpoint: serve this file
      </p>
      {challenge.wellKnown.map((u) => (
        <p key={u} className="cs__url">
          {u}
        </p>
      ))}
      <div className="cs__file">
        <code>{file}</code>
        <button className="sc__ghost" type="button" onClick={copy}>
          {copied ? "[ Copied ]" : "[ Copy ]"}
        </button>
      </div>
      <p className="cs__h">
        <span className="sc__n">b</span> Sign the consent with the account key
      </p>
      <details className="cs__doc">
        <summary>
          Scope {challenge.consent.scope.join(", ")} · valid until{" "}
          {challenge.consent.expiresAt.slice(11, 16)} UTC
        </summary>
        <pre>{JSON.stringify(challenge.consent, null, 2)}</pre>
      </details>
      <div className="sc__acts">
        <button className="btn" type="button" onClick={onSign} disabled={busy || signed}>
          {signed ? "[ Signed ]" : busy ? "Waiting for the wallet…" : "[ Sign in HashPack ]"}
        </button>
        <span className="sc__note">
          Sinon checks the token and the signature when you pay, before any money moves.
        </span>
      </div>
    </div>
  );
}
