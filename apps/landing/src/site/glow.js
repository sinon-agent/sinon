// Spotlight cards: a red light follows the pointer over every card. The rim
// lights up where the pointer is near (a red ring with a hot white core) and
// the card's face takes a faint red wash; cards near the pointer catch it
// even before it is over them. Plain CSS does the drawing; the
// pointer is passed in card-local pixels (--gx, --gy), since the cards move
// and fade while scrolling. Off for touch and reduced motion.

export function initGlow(sel = ".panel") {
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const cards = [...document.querySelectorAll(sel)];
  if (!cards.length) return;
  cards.forEach((c) => {
    c.setAttribute("data-glow", "");
  });
  let x = -1e4,
    y = -1e4,
    raf = 0;

  function paint() {
    raf = 0;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (r.bottom < -200 || r.top > innerHeight + 200) continue;
      c.style.setProperty("--gx", `${(x - r.left).toFixed(1)}px`);
      c.style.setProperty("--gy", `${(y - r.top).toFixed(1)}px`);
    }
  }
  const queue = () => {
    if (!raf) raf = requestAnimationFrame(paint);
  };
  const on = (v) =>
    document.documentElement.classList.toggle("is-glow", v && fine.matches && !reduce.matches);

  addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch") return;
      x = e.clientX;
      y = e.clientY;
      on(true);
      queue();
    },
    { passive: true },
  );
  // The cards slide under a still pointer while the page scrolls.
  addEventListener("scroll", queue, { passive: true });
  addEventListener("pointerout", (e) => {
    if (!e.relatedTarget) on(false);
  });
}
