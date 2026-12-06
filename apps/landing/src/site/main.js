// Wiring. Order matters: page furniture first, then the cloud, then the loop
// once the bust has loaded. Runs once, in the browser, after the page mounts.

import { initArmy } from "./army.js";
import { initCloud } from "./cloud.js";
import { initGlow } from "./glow.js";
import { initHeader, initHero } from "./header.js";
import { initLedger } from "./ledger.js";
import { initLoader, replayLoader } from "./loader.js";
import { initMotion } from "./motion.js";
import { initParallax } from "./parallax.js";
import { initPersuade } from "./persuade.js";
import { initReveal } from "./reveal.js";
import { initScroll } from "./scroll.js";
import { initSnap } from "./snap.js";
import { squircles } from "./squircle.js";
import { initVerdict } from "./verdict.js";

export function start() {
  const root = document.documentElement;
  const header = initHeader("[data-header]");
  initHero("[data-aim]");
  squircles();
  initReveal();
  initPersuade();

  const stage = document.querySelector("[data-stage]");
  const cloud = initCloud(stage);
  initLoader(cloud.ready);

  const sec = (k) => document.querySelector(`[data-screen="${k}"]`);
  const scroll = initScroll({
    persuade: sec("persuade"),
    run: sec("run"),
    breach: sec("breach"),
    army: sec("army"),
    proof: sec("proof"),
    economy: sec("economy"),
    rules: sec("rules"),
    agents: sec("agents"),
    cta: sec("cta"),
    foot: sec("foot"),
  });

  // Hero exit on the first scroll, with hysteresis so it doesn't flicker.
  function heroOut() {
    const s = scrollY / innerHeight;
    if (s > 0.05) root.classList.add("is-hero-out");
    else if (s <= 0.03) root.classList.remove("is-hero-out");
  }
  addEventListener("scroll", heroOut, { passive: true });

  // The footer lifts the scene with it: as it rises, the fixed stage (statue, horse and walls) and
  // the dust over it move up by as much, as if they were part of the page.
  const foot = document.querySelector("[data-screen='foot']");
  const lifted = [stage, document.querySelector(".parallax")].filter(Boolean);
  const ctaCol = document.querySelector("#cta .screen__col");
  let liftRaf = 0;
  const lift = () => {
    liftRaf = 0;
    const up = foot ? Math.max(0, innerHeight - foot.getBoundingClientRect().top) : 0;
    for (const el of lifted) el.style.transform = up ? `translate3d(0, ${-up}px, 0)` : "";
    // The last chapter's words step aside as the footer comes up; the scene stays.
    if (ctaCol) {
      const fade = Math.min(up / (innerHeight * 0.25), 1);
      ctaCol.style.opacity = fade ? String(1 - fade) : "";
      ctaCol.style.visibility = fade >= 1 ? "hidden" : "";
    }
  };
  addEventListener(
    "scroll",
    () => {
      if (!liftRaf) liftRaf = requestAnimationFrame(lift);
    },
    { passive: true },
  );
  addEventListener("resize", lift);
  lift();
  initSnap(scroll);
  initGlow(".panel");
  initVerdict();
  void initLedger(); // handles its own errors: the dashes stay
  heroOut();

  // The HUD frames the head; on wide screens the bust stands right.
  const lock = document.querySelector(".aim__lock");
  let lastTop = "",
    lastLock = "";
  cloud.onPlace = () => {
    const top = `${cloud.bustTopPct.toFixed(2)}%`;
    if (top !== lastTop) {
      root.style.setProperty("--bust-top", top);
      lastTop = top;
    }
    if (root.classList.contains("is-hero-out") || !cloud.headPx || !lock) return;
    const h = cloud.headPx;
    const vals = [h.x + h.w * 0.12, h.y - h.h * 0.22, h.w * 1.15, h.h * 1.05].map(Math.round);
    const key = vals.join();
    if (key === lastLock) return;
    lastLock = key;
    ["--lx", "--ly", "--lw", "--lh"].forEach((k, i) => {
      lock.style.setProperty(k, `${vals[i]}px`);
    });
    // The head's centre and size, for the hero's background rings.
    root.style.setProperty("--hcx", `${vals[0] + vals[2] / 2}px`);
    root.style.setProperty("--hcy", `${vals[1] + vals[3] / 2}px`);
    root.style.setProperty("--hs", `${vals[3]}px`);
  };
  const placeBust = () => {
    cloud.bustShift = innerWidth >= 768 ? 0.19 : 0;
    window.__site?.motion?.wake?.();
  };
  addEventListener("resize", placeBust);
  placeBust();

  // The readout follows the pointer.
  const hx = document.querySelector("[data-hx]"),
    hy = document.querySelector("[data-hy]");
  if (hx && hy)
    addEventListener(
      "pointermove",
      (e) => {
        if (root.classList.contains("is-hero-out")) return;
        hx.textContent = (e.clientX / innerWidth).toFixed(3);
        hy.textContent = (e.clientY / innerHeight).toFixed(3);
      },
      { passive: true },
    );

  // Dev: ?at=0.5 starts halfway down the page.
  const at = new URLSearchParams(location.search).get("at");
  if (at !== null) {
    history.scrollRestoration = "manual";
    addEventListener("load", () =>
      scrollTo(0, (+at || 0) * (document.documentElement.scrollHeight - innerHeight)),
    );
  }

  cloud.ready
    .then(() => {
      const motion = initMotion(cloud, scroll, { header, stage });
      window.__site = { cloud, header, motion };
      initArmy(document.querySelector("[data-army]"), cloud, motion.wake);
      initParallax(stage, { persuade: sec("persuade"), breach: sec("breach") });
      // The logo shows the loading screen and opens the page at the top again, as a fresh load.
      document.querySelector(".hd__brand")?.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation(); // not the in-page glide (snap.js)
        replayLoader(() => {
          scrollTo({ top: 0, behavior: "instant" });
          history.replaceState(null, "", location.pathname + location.search);
          root.classList.remove("is-hero-out");
          motion.reset();
        });
      });
    })
    .catch((err) => console.error("Sinon: the bust failed to load", err));
}
