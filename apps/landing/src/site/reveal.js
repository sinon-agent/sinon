// Reveal: blocks cascade in when they enter the reading band, and leave in the
// direction they came from. Titles split into words; ticks are built here; a
// light parallax moves [data-depth] blocks against the scroll.

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// The parts of a block that get their own step in the cascade, in DOM order.
const PARTS =
  ".screen__eyebrow, .screen__title .w, .screen__text, .chips > li, .panel__head, .panel__text, .rows > li, .path > li, .ticks, .kv, .panel__note, .field, .stats > div, .code, .army, .cta__line, .cta__btns, .cta__foot, .marquee, .log, .box";

function splitWords(title) {
  const text = title.textContent.replace(/\s+/g, " ").trim();
  title.setAttribute("aria-label", text);
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        const frag = document.createDocumentFragment();
        child.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) {
            frag.appendChild(document.createTextNode(part));
            return;
          }
          const w = document.createElement("span");
          w.className = "w";
          w.setAttribute("aria-hidden", "true");
          w.textContent = part;
          frag.appendChild(w);
        });
        child.replaceWith(frag);
      } else if (child.nodeType === 1) walk(child);
    }
  };
  walk(title);
}

function buildTicks(el) {
  const n = +el.dataset.ticks || 0;
  const hits = new Set((el.dataset.hits || "").split(",").filter(Boolean).map(Number));
  for (let j = 0; j < n; j++) {
    const i = document.createElement("i");
    i.style.setProperty("--j", j);
    if (hits.has(j)) i.className = "hit";
    el.appendChild(i);
  }
}

export function initReveal() {
  document.querySelectorAll("[data-ticks]").forEach(buildTicks);
  document.querySelectorAll(".screen__title").forEach(splitWords);

  const blocks = [...document.querySelectorAll("[data-reveal]")];
  for (const block of blocks) {
    let d = 0;
    const isPanel = block.classList.contains("panel");
    if (isPanel) {
      block.classList.add("rv", "rv--panel");
      block.style.setProperty("--d", 0);
      d = 160;
    }
    let lastWasWord = false;
    for (const part of block.querySelectorAll(PARTS)) {
      const word = part.classList.contains("w");
      const chip = part.matches(".chips > li");
      if (lastWasWord && !word) d += 60;
      part.classList.add("rv");
      if (word) part.classList.add("rv--word");
      if (chip) part.classList.add("rv--chip");
      part.style.setProperty("--d", d);
      d += word ? 45 : chip ? 60 : 90;
      lastWasWord = word;
    }
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const el = e.target;
        if (e.isIntersecting) {
          el.removeAttribute("data-dir");
          el.classList.add("is-in");
        } else {
          const rootMid = (e.rootBounds?.top ?? 0) + (e.rootBounds?.height ?? innerHeight) / 2;
          el.dataset.dir = e.boundingClientRect.top < rootMid ? "up" : "down";
          el.classList.remove("is-in");
        }
      }
    },
    { rootMargin: "-2% 0px -2% 0px" },
  ); // a block anywhere on screen is in: every chapter rests whole on one screen
  blocks.forEach((b) => {
    io.observe(b);
  });

  if (reduced) return;

  // Parallax: each block drifts against the scroll by its depth.
  const deep = [...document.querySelectorAll("[data-depth]")].map((el) => ({
    el,
    depth: +el.dataset.depth,
    mid: 0,
  }));
  const measure = () => {
    for (const d of deep) {
      d.el.style.translate = "";
      const r = d.el.getBoundingClientRect();
      d.mid = r.top + scrollY + r.height / 2;
    }
    apply();
  };
  let queued = false;
  const apply = () => {
    queued = false;
    const c = scrollY + innerHeight / 2;
    for (const d of deep) {
      if (Math.abs(d.mid - c) > innerHeight * 1.5) continue;
      d.el.style.translate = `0 ${(-(d.mid - c) * d.depth).toFixed(1)}px`;
    }
  };
  addEventListener(
    "scroll",
    () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(apply);
      }
    },
    { passive: true },
  );
  new ResizeObserver(measure).observe(document.body);
}
