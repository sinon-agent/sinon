// The loading screen. On first load it counts the scene's four models as they arrive (read from the browser's
// resource timing, so the loader in cloud.js is untouched), runs the figure up to the share
// loaded, and fades out once the scene is ready. If the scene fails or takes too long, it gets
// out of the way anyway: the page under it still works.

const PARTS = ["bust", "horse", "soldier", "hero"];
const SAY = ["Raising the horse", "Carving the face", "Arming the soldiers", "Opening the gate"];

export function initLoader(ready) {
  const root = document.documentElement;
  const el = document.querySelector("[data-loader]");
  if (!el) return;
  const pct = el.querySelector("[data-loader-pct]");
  const bar = el.querySelector("[data-loader-bar]");
  const say = el.querySelector("[data-loader-say]");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  root.classList.add("is-loading");
  const got = new Set();
  let target = 4; // a little life before the first model lands
  let shown = 0;
  let done = false;

  const mark = (name) => {
    if (got.has(name)) return;
    got.add(name);
    el.querySelector(`[data-loader-part="${name}"]`)?.classList.add("is-in");
    target = Math.max(target, Math.round((got.size / PARTS.length) * 92));
    if (say) say.textContent = SAY[Math.min(got.size, SAY.length - 1)];
  };
  const seen = (entries) => {
    for (const e of entries) {
      const m = /\/assets\/(\w+)\.bin/.exec(e.name);
      if (m && PARTS.includes(m[1])) mark(m[1]);
    }
  };
  seen(performance.getEntriesByType("resource"));
  let obs = null;
  try {
    obs = new PerformanceObserver((list) => seen(list.getEntries()));
    obs.observe({ type: "resource", buffered: true });
  } catch {
    // no resource timing: the figure waits for ready
  }

  const paint = () => {
    const v = Math.round(shown);
    if (pct) pct.textContent = String(v).padStart(3, "0");
    if (bar) bar.style.transform = `scaleX(${v / 100})`;
  };
  let raf = 0;
  const tick = () => {
    shown = still ? target : shown + (target - shown) * 0.12;
    if (target - shown < 0.5) shown = target;
    paint();
    if (shown < 100) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  const finish = (ok) => {
    if (done) return;
    done = true;
    obs?.disconnect();
    for (const n of PARTS) mark(n);
    target = 100;
    if (say) say.textContent = ok ? "Ready" : "Opening the page";
    if (!raf) raf = requestAnimationFrame(tick);
    setTimeout(
      () => {
        cancelAnimationFrame(raf);
        shown = 100;
        paint();
        root.classList.remove("is-loading");
        root.classList.add("is-loaded");
        setTimeout(() => el.setAttribute("hidden", ""), 900);
      },
      still ? 0 : 420,
    );
  };
  ready.then(
    () => requestAnimationFrame(() => finish(true)),
    () => finish(false),
  );
  setTimeout(() => finish(false), 15000);
}

/**
 * The loading screen again, for the logo: it covers the page, `covered` puts the page back at the
 * top under it, and it counts through the four models (already loaded) before it fades away.
 */
export function replayLoader(covered) {
  const root = document.documentElement;
  const el = document.querySelector("[data-loader]");
  if (!el || root.classList.contains("is-loading")) return false;
  const pct = el.querySelector("[data-loader-pct]");
  const bar = el.querySelector("[data-loader-bar]");
  const say = el.querySelector("[data-loader-say]");
  const parts = PARTS.map((n) => el.querySelector(`[data-loader-part="${n}"]`));
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  for (const p of parts) p?.classList.remove("is-in");
  if (pct) pct.textContent = "000";
  if (bar) bar.style.transform = "scaleX(0)";
  if (say) say.textContent = SAY[0];
  el.removeAttribute("hidden");
  root.classList.add("is-reloading", "is-loading");
  void el.offsetWidth; // start the fade in from transparent
  root.classList.remove("is-loaded");

  const COVER = still ? 0 : 260;
  const COUNT = still ? 0 : 1100;
  setTimeout(() => {
    covered();
    const t0 = performance.now();
    const tick = (now) => {
      const k = COUNT ? Math.min((now - t0) / COUNT, 1) : 1;
      const v = Math.round(k * 100);
      if (pct) pct.textContent = String(v).padStart(3, "0");
      if (bar) bar.style.transform = `scaleX(${k})`;
      const n = Math.min(PARTS.length, Math.floor(k * PARTS.length + 0.001));
      parts.forEach((p, i) => {
        p?.classList.toggle("is-in", i < n);
      });
      if (say) say.textContent = k >= 1 ? "Ready" : SAY[Math.min(n, SAY.length - 1)];
      if (k < 1) requestAnimationFrame(tick);
      else
        setTimeout(
          () => {
            root.classList.remove("is-reloading", "is-loading");
            root.classList.add("is-loaded");
            setTimeout(() => el.setAttribute("hidden", ""), 700);
          },
          still ? 0 : 300,
        );
    };
    requestAnimationFrame(tick);
  }, COVER);
  return true;
}
