// Step scrolling: one wheel flick, swipe or key press glides to the next
// resting place of the story (see scroll.rests()), instead of the reader
// having to scroll the whole way there.

const DUR = 1.15; // seconds per step
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function initSnap(scroll) {
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let anim = null,
    lastWheel = 0,
    endedAt = 0;

  function glide(to) {
    if (anim) cancelAnimationFrame(anim.raf);
    const from = scrollY,
      dist = to - from;
    if (Math.abs(dist) < 2) return;
    if (reduce.matches) {
      scrollTo(0, to);
      endedAt = performance.now();
      return;
    }
    // Longer jumps (nav links) take a little longer, never more than twice.
    const dur = DUR * Math.min(2, 0.8 + 0.2 * Math.sqrt(Math.abs(dist) / innerHeight)) * 1000;
    // A jump past whole chapters hides the chapters it flies by, so their text
    // and panels do not slide over the scene; they come back on arrival.
    root.classList.toggle("is-jumping", Math.abs(dist) > innerHeight * 1.5);
    const t0 = performance.now();
    anim = { to };
    const step = (now) => {
      const t = Math.min((now - t0) / dur, 1);
      scrollTo(0, from + dist * ease(t));
      if (t < 1) anim.raf = requestAnimationFrame(step);
      else {
        anim = null;
        endedAt = performance.now();
        root.classList.remove("is-jumping");
      }
    };
    anim.raf = requestAnimationFrame(step);
  }

  // The next rest past where we are (or are already heading) in that direction.
  function move(dir) {
    const r = scroll.rests(),
      y = anim ? anim.to : scrollY;
    // A rest only a few pixels on (panels still easing into place) is not a step: skip it.
    const to = dir > 0 ? r.find((v) => v > y + 40) : [...r].reverse().find((v) => v < y - 40);
    if (to !== undefined) glide(to);
  }

  // Wheel and trackpad: one gesture, one step. A trackpad keeps sending
  // events after the flick (inertia), so wait for a short quiet spell.
  addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey) return; // pinch zoom
      e.preventDefault();
      const now = performance.now(),
        quiet = now - lastWheel;
      lastWheel = now;
      if (anim || Math.abs(e.deltaY) < 4) return;
      if (quiet < 200 && now - endedAt < 1000) return;
      move(Math.sign(e.deltaY));
    },
    { passive: false },
  );

  // Touch: a swipe is one step.
  let ty = null;
  addEventListener(
    "touchstart",
    (e) => {
      ty = e.touches[0].clientY;
    },
    { passive: true },
  );
  addEventListener(
    "touchmove",
    (e) => {
      if (ty !== null) e.preventDefault();
    },
    { passive: false },
  );
  addEventListener("touchend", (e) => {
    if (ty === null) return;
    const d = ty - e.changedTouches[0].clientY;
    ty = null;
    if (Math.abs(d) > 30) move(Math.sign(d));
  });

  // Keys.
  addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    const k = e.key;
    let dir = 0;
    if (k === "ArrowDown" || k === "PageDown" || (k === " " && !e.shiftKey)) dir = 1;
    else if (k === "ArrowUp" || k === "PageUp" || (k === " " && e.shiftKey)) dir = -1;
    else if (k === "Home") {
      e.preventDefault();
      glide(0);
      return;
    } else if (k === "End") {
      e.preventDefault();
      const r = scroll.rests();
      glide(r[r.length - 1]);
      return;
    }
    if (!dir) return;
    e.preventDefault();
    move(dir);
  });

  // In-page links glide too: to the first rest at or past the target's top.
  addEventListener("click", (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute("href").slice(1);
    const el = id === "top" ? null : document.getElementById(id);
    if (id !== "top" && !el) return;
    e.preventDefault();
    const top = el ? el.getBoundingClientRect().top + scrollY : 0;
    const r = scroll.rests();
    glide(el ? (r.find((v) => v >= top - 1) ?? r[r.length - 1]) : 0);
    history.replaceState(null, "", `#${id}`);
  });

  return { move, glide };
}
