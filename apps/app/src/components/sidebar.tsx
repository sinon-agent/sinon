"use client";

// The console's frame: a bar across the top with Sinon's prompt and what the console is talking to
// (the network, the backend, the wallet), and a sidebar with the pages as `// LINKS`, a red bar
// beside the current one.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { apiConfigured, getHealth } from "@/lib/api";
import { HEDERA_NET } from "@/lib/ens";
import { useAccount } from "@/lib/session";

const ITEMS = [
  { href: "/dashboard", label: "DASHBOARD", also: [] },
  { href: "/scan", label: "SCAN", also: ["/run"] },
  { href: "/verdict", label: "VERDICT", also: [] },
  { href: "/treasury", label: "TREASURY", also: [] },
  { href: "/fleet", label: "ABOUT SINON", also: [] },
] as const;

const NOISE = "!<>-_\\/[]{}=+*^?#01ABCDEF";

/** On hover a label decodes from noise, left to right. */
function scramble(e: PointerEvent<HTMLElement>) {
  const t = e.currentTarget.querySelector<HTMLElement>("[data-word]");
  const word = t?.dataset.word;
  if (!t || !word || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const t0 = performance.now();
  const step = (now: number) => {
    const k = (now - t0) / 22;
    t.textContent = [...word]
      .map((c, i) => (c === " " || i < k - 3 ? c : NOISE[Math.floor(Math.random() * NOISE.length)]))
      .join("");
    if (k - 3 < word.length) requestAnimationFrame(step);
    else t.textContent = word;
  };
  requestAnimationFrame(step);
}

type Backend = "reading" | "online" | "offline" | "unset";

/** Asks the backend for /health now and every 30 s while the tab is open. */
function useBackend(): Backend {
  const [state, setState] = useState<Backend>(apiConfigured ? "reading" : "unset");
  useEffect(() => {
    if (!apiConfigured) return;
    let live = true;
    const read = () => getHealth().then((ok) => live && setState(ok ? "online" : "offline"));
    void read();
    const t = setInterval(read, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return state;
}

export function Sidebar() {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  const [pip, setPip] = useState<{ y: number; h: number } | null>(null);
  const backend = useBackend();
  const account = useAccount();

  // The bar slides beside the current page's link.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measured when the page changes
  useLayoutEffect(() => {
    const place = () => {
      const on = nav.current?.querySelector<HTMLElement>("a[aria-current]");
      setPip(on ? { y: on.offsetTop, h: on.offsetHeight } : null);
    };
    place();
    document.fonts?.ready.then(place);
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [path]);

  const status = (
    <dl className="top__status" aria-label="Connection">
      <div>
        <dt>Network</dt>
        <dd>Hedera {HEDERA_NET}</dd>
      </div>
      <div>
        <dt>Backend</dt>
        <dd className={`sb__dot sb__dot--${backend}`}>
          {backend === "online"
            ? "Online"
            : backend === "offline"
              ? "Not answering"
              : backend === "unset"
                ? "Not set"
                : "Checking"}
        </dd>
      </div>
      <div>
        <dt>Wallet</dt>
        <dd className={`sb__dot sb__dot--${account ? "online" : "idle"}`}>
          {account ?? "Not connected"}
        </dd>
      </div>
    </dl>
  );

  return (
    <>
      <header className="top">
        <Link className="sb__brand" href="/scan" aria-label="Sinon console">
          {/* biome-ignore lint/performance/noImgElement: a 500-byte SVG mark */}
          <img className="sb__mark" src="/sinon-mark.svg" alt="" width={24} height={24} />
          <span className="sb__prompt" aria-hidden="true">
            <span>~/sinon</span>
            <span className="sb__sign">$</span>
            <i className="sb__caret" />
          </span>
        </Link>
        {status}
      </header>
      <aside className="sb">
        <nav ref={nav} className={`sb__nav${pip ? " is-on" : ""}`} aria-label="Console">
          <i
            className="sb__pip"
            aria-hidden="true"
            style={pip ? { height: pip.h, transform: `translateY(${pip.y}px)` } : undefined}
          />
          {ITEMS.map((i) => {
            const on = [i.href, ...i.also].some((h) => path.startsWith(h));
            return (
              <Link
                key={i.href}
                href={i.href}
                aria-current={on ? "page" : undefined}
                onPointerEnter={scramble}
              >
                <span className="sb__sl" aria-hidden="true">
                  {"//"}
                </span>
                <span data-word={i.label}>{i.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
