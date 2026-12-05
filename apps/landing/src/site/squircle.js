// Smooth corners: every [data-sq] element is clipped to a squircle
// built from its own border radius, with 60% corner smoothing. CSS border-radius
// stays underneath as the no-JS fallback.

const SMOOTHING = 0.6;
const rad = (d) => (d * Math.PI) / 180;

// One corner's curve parameters: a short arc eased into the edges by two cubics.
function corner(r, smoothing, budget) {
  let p = (1 + smoothing) * r;
  smoothing = Math.min(smoothing, budget / r - 1);
  p = Math.min(p, budget);
  const arc = 90 * (1 - smoothing);
  const arcLen = Math.sin(rad(arc / 2)) * r * Math.SQRT2;
  const alpha = (90 - arc) / 2;
  const p34 = r * Math.tan(rad(alpha / 2));
  const beta = 45 * smoothing;
  const c = p34 * Math.cos(rad(beta));
  const d = c * Math.tan(rad(beta));
  const b = (p - arcLen - c - d) / 3;
  const a = 2 * b;
  return { a, b, c, d, p, arcLen, r };
}

function path(w, h, radius) {
  const budget = Math.min(w, h) / 2;
  const r = Math.min(radius, budget);
  if (r <= 0) return null;
  const { a, b, c, d, p, arcLen: L } = corner(r, SMOOTHING, budget);
  const f = (n) => +n.toFixed(2);
  return (
    `path('M ${f(w - p)} 0 c ${f(a)} 0 ${f(a + b)} 0 ${f(a + b + c)} ${f(d)} a ${f(r)} ${f(r)} 0 0 1 ${f(L)} ${f(L)} c ${f(d)} ${f(c)} ${f(d)} ${f(b + c)} ${f(d)} ${f(a + b + c)} ` +
    `L ${f(w)} ${f(h - p)} c 0 ${f(a)} 0 ${f(a + b)} ${f(-d)} ${f(a + b + c)} a ${f(r)} ${f(r)} 0 0 1 ${f(-L)} ${f(L)} c ${f(-c)} ${f(d)} ${f(-(b + c))} ${f(d)} ${f(-(a + b + c))} ${f(d)} ` +
    `L ${f(p)} ${f(h)} c ${f(-a)} 0 ${f(-(a + b))} 0 ${f(-(a + b + c))} ${f(-d)} a ${f(r)} ${f(r)} 0 0 1 ${f(-L)} ${f(-L)} c ${f(-d)} ${f(-c)} ${f(-d)} ${f(-(b + c))} ${f(-d)} ${f(-(a + b + c))} ` +
    `L 0 ${f(p)} c 0 ${f(-a)} 0 ${f(-(a + b))} ${f(d)} ${f(-(a + b + c))} a ${f(r)} ${f(r)} 0 0 1 ${f(L)} ${f(-L)} c ${f(c)} ${f(-d)} ${f(b + c)} ${f(-d)} ${f(a + b + c)} ${f(-d)} Z')`
  );
}

export function squircles(root = document) {
  const els = root.querySelectorAll("[data-sq]");
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) {
      const el = e.target;
      const box = e.borderBoxSize?.[0];
      const w = box ? box.inlineSize : el.offsetWidth;
      const h = box ? box.blockSize : el.offsetHeight;
      const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      const p = w && h ? path(w, h, r) : null;
      el.style.clipPath = p || "";
    }
  });
  els.forEach((el) => {
    ro.observe(el);
  });
}
