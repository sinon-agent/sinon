// Header: Sinon's prompt, a live clock if there is one (HH:MM, then seconds in a quieter tone), the status
// line that flips from "probing" to "breach confirmed" in the red chapter,
// and the chapter links, which mark the one in view.

export function initHeader(sel) {
  const el = document.querySelector(sel);
  if (!el) return {};
  const hm = el.querySelector("[data-hm]");
  const s = el.querySelector("[data-s]");
  const time = el.querySelector("[data-clock]");
  const status = el.querySelector("[data-status]");
  const fmt = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  let timer = 0;

  function tick() {
    if (!hm || !s || !time) return; // no clock in this header
    const now = new Date();
    const [H, M, S] = fmt
      .formatToParts(now)
      .filter((p) => p.type !== "literal")
      .map((p) => p.value);
    const hmText = `${H}:${M}`;
    if (hm.textContent !== hmText) hm.textContent = hmText;
    s.textContent = `:${S}`;
    time.setAttribute("datetime", now.toISOString());
    clearTimeout(timer);
    timer = setTimeout(tick, 1000 - now.getMilliseconds() + 5);
  }
  tick();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });

  // The chapter in view: its link is marked current and the pip slides under it.
  const nav = el.querySelector(".hd__nav"),
    pip = el.querySelector(".hd__pip");
  const links = [...el.querySelectorAll('.hd__nav a[href^="#"]')]
    .map((a) => ({ a, t: document.getElementById(a.getAttribute("href").slice(1)) }))
    .filter((l) => l.t);
  let current = null;
  function spy() {
    const line = scrollY + innerHeight * 0.5;
    // The nearest chapter above the line, whatever order the links are in.
    let on = null,
      best = -Infinity;
    for (const l of links) {
      const top = l.t.getBoundingClientRect().top + scrollY;
      if (top <= line && top > best) {
        best = top;
        on = l.a;
      }
    }
    if (on === current) return;
    current?.removeAttribute("aria-current");
    current = on;
    nav?.classList.toggle("is-on", !!on);
    if (!on) return;
    on.setAttribute("aria-current", "location");
    pip.style.width = `${on.offsetWidth}px`;
    pip.style.transform = `translateX(${on.offsetLeft}px)`;
  }
  addEventListener("scroll", spy, { passive: true });
  addEventListener("resize", () => {
    const c = current;
    current = null;
    c?.removeAttribute("aria-current");
    spy();
  });
  document.fonts?.ready.then(() => {
    const c = current;
    current = null;
    c?.removeAttribute("aria-current");
    spy();
  });
  spy();

  // Off the top of the page the capsule draws in.
  // Its width is measured once in the capsule pose (an auto width does not animate).
  const measure = () => {
    const was = el.classList.contains("is-tight");
    el.classList.add("is-measure", "is-tight");
    el.style.setProperty("--hd-w", `${Math.ceil(el.getBoundingClientRect().width)}px`);
    el.classList.toggle("is-tight", was);
    void el.offsetWidth;
    el.classList.remove("is-measure");
  };
  const bar = document.querySelector("[data-progress]");
  const tight = () => {
    const off = scrollY > 40;
    el.classList.toggle("is-tight", off);
    if (!bar) return;
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.classList.toggle("is-on", off);
    bar.style.setProperty("--p", max > 0 ? Math.min(scrollY / max, 1).toFixed(4) : "0");
  };
  addEventListener("scroll", tight, { passive: true });
  addEventListener("resize", () => {
    measure();
    tight();
  });
  document.fonts?.ready.then(measure);
  measure();
  tight();

  // The prompt: Sinon's shell, typed out; in the red chapter it is root on Troy.
  const path = el.querySelector("[data-prompt]"),
    sign = el.querySelector("[data-sign]");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let typing = 0;
  function type(text, mark) {
    clearInterval(typing);
    if (!path) return;
    if (calm.matches) {
      path.textContent = text;
      sign.textContent = mark;
      measure();
      return;
    }
    let n = 0;
    path.textContent = "";
    sign.textContent = mark;
    typing = setInterval(() => {
      path.textContent = text.slice(0, ++n);
      if (n >= text.length) {
        clearInterval(typing);
        measure();
      }
    }, 42);
  }

  scramble(el);

  type("~/sinon", "$");

  let breach = false;
  return {
    // Called by the motion loop with the red share (0..1) of the scene.
    setBreach(on) {
      if (on === breach) return;
      breach = on;
      document.documentElement.classList.toggle("is-breach", on);
      if (status) status.textContent = on ? "Breach confirmed" : "Sinon is probing";
      type(on ? "root@troy:~" : "~/sinon", on ? "#" : "$");
    },
  };
}

// Hover: the label decodes from noise, left to right.
const NOISE = "!<>-_\\/[]{}=+*^?#01ABCDEF";
export function scramble(scope) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  for (const t of scope.querySelectorAll("[data-scramble]")) {
    const word = t.textContent;
    let raf = 0;
    t.closest("a").addEventListener("pointerenter", () => {
      if (calm.matches) return;
      cancelAnimationFrame(raf);
      const t0 = performance.now();
      const step = (now) => {
        const k = (now - t0) / 22; // letters settled
        t.textContent = [...word]
          .map((c, i) =>
            c === " " || i < k - 3 ? c : NOISE[Math.floor(Math.random() * NOISE.length)],
          )
          .join("");
        if (k - 3 < word.length) raf = requestAnimationFrame(step);
        else t.textContent = word;
      };
      raf = requestAnimationFrame(step);
    });
  }
}

// The hero HUD: hover scramble on its links, the claim and the name decode in.
export function initHero(sel) {
  const el = document.querySelector(sel);
  if (!el) return;
  scramble(el);
  const cue = document.querySelector(".hero__cue");
  if (cue) scramble(cue);
  decodeAll();
}

// Text that resolves out of noise, letter by letter, once on load.
function decodeAll() {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll("[data-decode]").forEach((t, n) => {
    const word = t.dataset.decode || t.textContent;
    if (calm) {
      t.textContent = word;
      return;
    }
    const delay = t.dataset.decode ? 1300 : 250 + n * 160;
    const noise = () => NOISE[Math.floor(Math.random() * NOISE.length)];
    t.textContent = [...word].map((c) => (c === " " ? c : noise())).join("");
    setTimeout(() => {
      const t0 = performance.now();
      const step = (now) => {
        const k = (now - t0) / 34;
        t.textContent = [...word].map((c, i) => (c === " " || i < k - 4 ? c : noise())).join("");
        if (k - 4 < word.length) requestAnimationFrame(step);
        else t.textContent = word;
      };
      requestAnimationFrame(step);
    }, delay);
  });
}
