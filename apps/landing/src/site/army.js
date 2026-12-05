// The army. On wide screens each of the nine soldiers on the field wears a
// name tag that follows his head; on phones the panel's graph does the job.
// Pointing at (or tabbing to) a tag or a graph node shows its subname and
// what it does in the panel.

// Soldier ids run left to right along the line; Agamemnon (4) is the one in
// the middle, the soldier the camera later meets face to face.
const KIND = { llm: "Model", code: "Code", lead: "Lead", target: "Target" };
const LINE = [
  "ajax",
  "telemachus",
  "odysseus",
  "diomedes",
  "agamemnon",
  "patroclus",
  "calchas",
  "nestor",
  "palamedes",
];

export function initArmy(panel, cloud, wake) {
  if (!panel) return;
  const name = panel.querySelector("[data-army-name]"),
    role = panel.querySelector("[data-army-role]");
  const nodes = [...panel.querySelectorAll(".army__node")];
  const byKey = Object.fromEntries(
    nodes.map((g) => [g.dataset.key || g.dataset.name.split(".")[0], g]),
  );
  const kind = (g) =>
    g.classList.contains("army__node--llm")
      ? "llm"
      : g.classList.contains("army__node--target")
        ? "target"
        : g.classList.contains("army__node--lead")
          ? "lead"
          : "code";

  // The tags: one layer over the scene, under the text.
  const layer = document.createElement("div");
  layer.className = "tags";
  const tags = LINE.map((k) => {
    const g = byKey[k],
      b = document.createElement("button");
    b.type = "button";
    b.className = `tag tag--${kind(g)}`;
    // A HUD label over his head: a dot for his kind and his name.
    b.innerHTML = `<i aria-hidden="true"></i><span>${g.querySelector("text").textContent}</span>`;
    b.setAttribute("aria-label", `${g.dataset.name}: ${g.dataset.role}`);
    b.dataset.key = k;
    layer.append(b);
    return b;
  });
  // The picked soldier's brief: one quiet caption line at the bottom centre,
  // like a subtitle, while his label lights up on the field.
  const hud = document.createElement("div");
  hud.className = "hud";
  hud.innerHTML =
    '<span class="hud__top"><b class="hud__name"></b><span class="hud__kind"></span></span><span class="hud__sub"></span><p class="hud__role"></p>';
  layer.append(hud);
  // A summary of the line-up.
  const count = (c) => LINE.filter((k) => kind(byKey[k]) === c).length;
  // The roster's head: the chapter's heading, moved down off the field and
  // set over the cards, with the count on the right.
  const sum = document.createElement("div");
  sum.className = "tags__sum";
  sum.setAttribute("aria-hidden", "true"); // the real heading stays in the chapter for readers
  sum.innerHTML =
    `<div class="tags__title"><b>Every soldier has a name.</b> <span class="tags__quiet">Three think, five just count.</span></div>` +
    `<div class="tags__count"><span>sinonai.eth</span><span><i class="d d--lead"></i>1 lead</span><span><i class="d d--llm"></i>${count("llm")} model</span><span><i class="d d--code"></i>${count("code")} code</span><em>Verdicts and money: code only</em></div>`;
  layer.append(sum);

  // The picked soldier: a dossier bottom right, and brackets locked on him.
  const info = (k) => {
    const g = byKey[k];
    return {
      k,
      name: g.querySelector("text").textContent,
      sub: g.dataset.name,
      role: g.dataset.role,
      short: g.dataset.short,
      kind: kind(g),
    };
  };
  const dossier = document.createElement("div");
  dossier.className = "dossier";
  dossier.innerHTML =
    '<div class="dossier__head"><span>Subject</span><span class="dossier__k"></span></div><div class="dossier__body"><p class="dossier__name"></p><p class="dossier__sub"></p><p class="dossier__role"></p></div>';
  const lockon = document.createElement("div");
  lockon.className = "lockon";
  lockon.innerHTML = "<i></i><i></i><i></i><i></i>";
  layer.append(dossier, lockon);
  document.querySelector("[data-stage]").after(layer);

  let on = null;
  const pick = (k) => {
    const g = byKey[k];
    if (!g || on === k) return;
    on = k;
    for (const n of nodes) n.classList.toggle("is-on", n === g);
    for (const t of tags) t.classList.toggle("is-on", t.dataset.key === k);
    hud.dataset.kind = kind(g);
    hud.querySelector(".hud__name").textContent = g.querySelector("text").textContent;
    hud.querySelector(".hud__kind").textContent = KIND[kind(g)];
    hud.querySelector(".hud__sub").textContent = g.dataset.name;
    hud.querySelector(".hud__role").textContent = g.dataset.role;
    hud.classList.remove("is-in");
    void hud.offsetWidth;
    hud.classList.add("is-in");
    name.textContent = g.dataset.name;
    const d = info(k);
    dossier.querySelector(".dossier__k").textContent = KIND[d.kind];
    dossier.dataset.kind = d.kind;
    dossier.querySelector(".dossier__name").textContent = d.name;
    dossier.querySelector(".dossier__sub").textContent = d.sub;
    dossier.querySelector(".dossier__role").textContent = d.role;
    dossier.classList.remove("is-in");
    void dossier.offsetWidth;
    dossier.classList.add("is-in");
    role.textContent = g.dataset.role;
    if (cloud) cloud.focus = LINE.indexOf(k);
    wake?.(); // redraw, so the picked soldier lights up even when the scene is still
    if (typeof layout === "function") layout();
  };
  const key = (g) => g.dataset.name.split(".")[0];
  for (const g of nodes)
    for (const ev of ["pointerenter", "focus", "click"]) g.addEventListener(ev, () => pick(key(g)));
  for (const t of tags)
    for (const ev of ["pointerenter", "focus", "click"])
      t.addEventListener(ev, () => pick(t.dataset.key));
  pick("agamemnon");

  // While the chapter is up, the pick walks the line by itself, from the
  // leader outwards; pointing at a card holds it there.
  const TOUR = [
    "agamemnon",
    "telemachus",
    "odysseus",
    "nestor",
    "ajax",
    "diomedes",
    "patroclus",
    "calchas",
    "palamedes",
  ];
  let held = false;
  layer.addEventListener("pointerover", (e) => {
    if (e.target.closest(".tag")) held = true;
  });
  layer.addEventListener("pointerout", (e) => {
    if (e.target.closest(".tag") && !e.relatedTarget?.closest?.(".tag")) held = false;
  });
  setInterval(() => {
    if (
      held ||
      !layer.classList.contains("is-on") ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    pick(TOUR[(TOUR.indexOf(on) + 1) % TOUR.length]);
  }, 3200);

  // Follow the heads. Shown only while the army chapter is up.
  let lastPts = null,
    lastShow = 0;
  var layout = () => {
    const pts = lastPts,
      show = lastShow;
    if (!pts) return;
    layer.style.opacity = show.toFixed(3);
    layer.classList.toggle("is-on", show > 0.5);
    if (show < 0.01) return;
    // Each label floats over its soldier's head; the picked one opens into
    // his brief, its stem down to the helmet.
    const W = innerWidth,
      H = innerHeight,
      pad = 24;
    // The labels stand on one line above the tallest head, like a HUD row.
    // Where two would touch, they slide apart along the row (kept together
    // as a group, centred on their heads), and each stem drops straight from
    // the label to its own soldier's head.
    const gap = 6,
      vis = [];
    pts.forEach((p, i) => {
      const t = tags[i];
      t.style.visibility = p.z < 1 ? "" : "hidden";
      if (p.z < 1 && p.x > 0 && p.x < W)
        vis.push({ i, cx: p.x, hy: p.y, w: t.offsetWidth, h: t.offsetHeight });
      else t.style.visibility = "hidden"; // its soldier is off the screen
    });
    if (vis.length) {
      vis.sort((a, b) => a.cx - b.cx);
      const th = Math.max(...vis.map((v) => v.h));
      const rowY = Math.min(...vis.map((v) => v.hy)) - 18 - th;
      // Too many for one line (narrow screens): every other label takes a
      // second line above, so each line has room.
      const total = vis.reduce((n, v) => n + v.w + gap, -gap);
      const rows =
        total > W - 2 * pad
          ? [vis.filter((_v, k) => k % 2 === 0), vis.filter((_v, k) => k % 2)]
          : [vis];
      const span = (g) => g.reduce((n, v) => n + v.w, 0) + gap * (g.length - 1);
      const left = (g) => g.reduce((n, v) => n + v.cx, 0) / g.length - span(g) / 2;
      rows.forEach((row, r) => {
        const y = rowY - r * (th + gap);
        // Groups of touching labels, each laid out side by side around the
        // mean of its heads; merge groups until none overlap.
        const groups = row.map((v) => [v]);
        for (let merged = true; merged; ) {
          merged = false;
          for (let k = 0; k < groups.length - 1; k++) {
            if (left(groups[k]) + span(groups[k]) + gap > left(groups[k + 1])) {
              groups.splice(k, 2, groups[k].concat(groups[k + 1]));
              merged = true;
              break;
            }
          }
        }
        // Then one sweep each way, so none touches the next or leaves the screen.
        const xs = [];
        for (const g of groups) {
          let x = left(g);
          for (const v of g) {
            xs.push(x);
            x += v.w + gap;
          }
        }
        for (let k = 0; k < row.length; k++)
          xs[k] = Math.max(xs[k], k ? xs[k - 1] + row[k - 1].w + gap : pad);
        for (let k = row.length - 1; k >= 0; k--)
          xs[k] = Math.min(
            xs[k],
            k < row.length - 1 ? xs[k + 1] - gap - row[k].w : W - pad - row[k].w,
          );
        row.forEach((v, k) => {
          const x = xs[k],
            t = tags[v.i];
          t.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
          // The stem: from under the label straight down to the head.
          t.style.setProperty("--stem", `${Math.max(6, v.hy - 4 - (y + v.h)).toFixed(1)}px`);
          t.style.setProperty("--sx", `${Math.max(4, Math.min(v.w - 4, v.cx - x)).toFixed(1)}px`);
        });
      });
    }
    const y = H - pad;
    sum.style.width = `${W - 2 * pad}px`;
    sum.style.transform = `translate(${pad}px, ${(y - sum.offsetHeight).toFixed(1)}px)`;
    // Brackets on the picked soldier, from his tag down; the dossier over the count.
    dossier.style.bottom = `${pad + sum.lastElementChild.offsetHeight + 12}px`;
    const pi = LINE.indexOf(on),
      pp = pts[pi];
    if (pp) {
      const w = 120,
        h = 170;
      lockon.style.transform = `translate(${(pp.x - w / 2).toFixed(1)}px, ${(pp.y - 6).toFixed(1)}px)`;
      lockon.style.width = `${w}px`;
      lockon.style.height = `${h}px`;
    }
  };
  if (cloud)
    cloud.onSoldiers = (pts, show) => {
      lastPts = pts;
      lastShow = show;
      layout();
    };
}
