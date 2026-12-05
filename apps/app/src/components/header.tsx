"use client";

// The landing page's header, for the console: Sinon's prompt, the pages as `// LINKS` with a red
// pip under the current one. It stays across the top while the page scrolls.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type PointerEvent, useLayoutEffect, useRef, useState } from "react";

const ITEMS = [
  { href: "/scan", label: "NEW SCAN" },
  { href: "/verdict", label: "VERDICT" },
  { href: "/treasury", label: "TREASURY" },
  { href: "/fleet", label: "ABOUT SINON" },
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

export function Header() {
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  const [pip, setPip] = useState<{ x: number; w: number } | null>(null);

  // The pip slides under the current page's link, and follows it when the fonts or width change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measured when the page changes
  useLayoutEffect(() => {
    const place = () => {
      const on = nav.current?.querySelector<HTMLElement>("a[aria-current]");
      setPip(on ? { x: on.offsetLeft, w: on.offsetWidth } : null);
    };
    place();
    document.fonts?.ready.then(place);
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [path]);

  return (
    <header className="hd">
      <div className="hd__lead">
        <Link className="hd__brand" href="/scan" aria-label="Sinon console">
          {/* biome-ignore lint/performance/noImgElement: a 500-byte SVG mark */}
          <img className="hd__mark" src="/sinon-mark.svg" alt="" width={26} height={26} />
          <span className="hd__prompt" aria-hidden="true">
            <span className="hd__path">~/sinon</span>
            <span className="hd__sign">$</span>
            <i className="hd__caret" />
          </span>
        </Link>
      </div>
      <nav ref={nav} className={`hd__nav${pip ? " is-on" : ""}`} aria-label="Console">
        <i
          className="hd__pip"
          aria-hidden="true"
          style={pip ? { width: pip.w, transform: `translateX(${pip.x}px)` } : undefined}
        />
        {ITEMS.map((i) => {
          const on = path.startsWith(i.href);
          return (
            <Link
              key={i.href}
              href={i.href}
              aria-current={on ? "page" : undefined}
              onPointerEnter={scramble}
            >
              <span className="hd__sl" aria-hidden="true">
                {"//"}
              </span>
              <span className="hd__lbl" data-word={i.label}>
                {i.label}
              </span>
            </Link>
          );
        })}
      </nav>
      <div className="hd__side" />
    </header>
  );
}
