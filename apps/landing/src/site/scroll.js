// Scroll → story. Turns the scroll position into the numbers that drive the
// scene. Each is eased in over a window measured from a chapter's top, in
// viewport heights:
//   cam    camera shot, 0 … 11 (see SHOTS in motion.js); holds between moves
//   morph  0 bust … 1 horse (the grains scatter in between)
//   door   0 shut … 1 open (the ladder unrolls at the end)
//   exit   0 soldiers inside … 1 all out and formed up
//   red    0 bronze … 1 breach red
//   hero   0 … 1 the close-up soldier resolves
//   rules  0 … 1 pulled back for the rules
//   tags   0 … 1 the soldiers' name tags, while the army chapter is up
//   proof  0 … 1 the canary chest resolves
//   beats, rush      timed beats (gate and horse, the two legs of the charge): on, and hurried
//   gateGone         the gate dissolves once the camera is in close on the horse
//   troy   0 … 1 the city resolves

const smooth = (a, b, v) => {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export function initScroll(sections) {
  const tops = {};
  let vh = innerHeight;
  const measure = () => {
    vh = innerHeight;
    for (const [k, el] of Object.entries(sections))
      tops[k] = el.getBoundingClientRect().top + scrollY;
  };
  measure();
  new ResizeObserver(measure).observe(document.body);
  // Fonts and late layout move the chapters without resizing the body.
  document.fonts?.ready.then(measure);
  addEventListener("load", measure);
  for (const el of Object.values(sections)) new ResizeObserver(measure).observe(el);

  const around = (top, a, b, y) => smooth(top + a * vh, top + b * vh, y);

  // Camera stops: [chapter, offset in vh, shot]. Between two stops the shot
  // eases from one to the next; where two stops share a shot, it holds.
  const STOPS = [
    [null, 0, 0],
    ["persuade", 0.1, 1], // Troy's gate, shut
    ["persuade", 0.7, 2], // it opens, the horse is wheeled in
    ["run", -0.45, 2],
    ["run", 0.15, 3], // the gate
    ["breach", -0.6, 3],
    ["breach", -0.05, 4], // gate, ladder and the ground in front
    ["army", -0.6, 4],
    ["army", 0.0, 5], // the army, all nine (in place by the time any screen rests here)
    ["army", 0.6, 5],
    ["proof", 0.3, 6], // in with the charge to the canary chest
    ["proof", 0.65, 6],
    ["economy", 0.3, 7], // the treasury
    ["economy", 0.65, 7],
    ["rules", -0.3, 8], // the hero at a few paces
    ["rules", 0.25, 9], // head on, the charge behind
    ["agents", -0.6, 9],
    ["agents", 0.3, 10], // up over the whole camp
    ["cta", -0.7, 10],
    ["cta", 0.0, 11], // far back: Troy at night
  ];

  return {
    // Resting places for step scrolling: the top of the page, then one per
    // chapter, with its text whole in the window: centred when it fits,
    // otherwise its top just under the header. The camera moves on the way
    // between two of them, and has arrived by the time the text is in place.
    rests() {
      const maxY = document.documentElement.scrollHeight - vh,
        HEAD = 88;
      const ys = [0];
      for (const el of Object.values(sections)) {
        const c = el.querySelector(".screen__col");
        if (!c) continue;
        const r = c.getBoundingClientRect(),
          top = r.top + scrollY,
          h = r.height;
        // A phone centres the column in the room under the header; wider screens in the window.
        const phone = innerWidth < 768;
        if (h <= (phone ? vh - HEAD - 32 : vh - 2 * HEAD)) {
          ys.push(phone ? top + h / 2 - (vh + HEAD) / 2 : top + h / 2 - vh / 2);
          continue;
        }
        // Taller than the window (a phone): rest at its top, then a window at a time with a little
        // overlap, until its foot is in view, so every line of it can be read.
        const FOOT = 24,
          last = top + h + FOOT - vh;
        for (let y = top - HEAD; ; y += vh - HEAD - 2 * FOOT) {
          ys.push(Math.min(y, last));
          if (y >= last) break;
        }
      }
      const out = [];
      for (const y of ys.map((v) => Math.round(Math.min(Math.max(v, 0), maxY))))
        if (!out.length || y - out[out.length - 1] > 40) out.push(y);
      return out;
    },
    at(y) {
      let cam = 0;
      for (let i = 1; i < STOPS.length; i++) {
        const [k0, o0, s0] = STOPS[i - 1],
          [k1, o1, s1] = STOPS[i];
        const y0 = (k0 ? tops[k0] : 0) + o0 * vh,
          y1 = (k1 ? tops[k1] : 0) + o1 * vh;
        if (y <= y0) break;
        cam = s0 + (s1 - s0) * smooth(y0, y1, y);
      }
      // The close-up: everything else steps back for the rules, then returns.
      const hero = around(tops.rules, -0.35, 0.1, y) * (1 - around(tops.agents, -0.6, -0.1, y));
      return {
        cam,
        morph: around(tops.persuade, -0.92, 0.2, y),
        door: around(tops.run, 0.05, 0.65, y),
        exit: around(tops.breach, -0.55, -0.12, y), // all out and in line by the time the chapter rests
        red: around(tops.breach, -0.35, 0.2, y),
        hero,
        rules: around(tops.rules, -0.6, 0.15, y),
        proof: around(tops.proof, -0.6, -0.25, y),
        // The gate dissolves once the camera is in close on the horse. For the
        // agents it stands again, ahead of the army (gateFront), and is opened
        // a crack (invite): this time Troy lets them in on purpose.
        gateGone: 1 - (1 - around(tops.run, 0.2, 0.6, y)) - around(tops.agents, -0.6, -0.2, y), // stays whole till the finale storm swaps it out
        gateFront: y >= tops.agents - 0.9 * vh ? 1 : 0, // ends when the finale swaps in (motion.js)
        invite: around(tops.agents, 0.0, 0.4, y),
        // The horse fades out as the camera swings round behind the army, and back for the finale.
        horseAway: around(tops.agents, -1.0, -0.6, y),
        // The finale: Sinon himself stands again, before Troy at night.
        sinonBack: around(tops.cta, -0.6, -0.1, y),
        // From the gate to the finale the dots blow apart and settle again as Sinon.
        fin: around(tops.cta, -0.85, -0.1, y),
        coinsLive: y >= tops.proof - 0.7 * vh && y < tops.rules - 0.3 * vh ? 1 : 0, // coins fly only in the proof and treasury chapters
        troy: around(tops.cta, -0.75, -0.1, y),
        vform: around(tops.army, -0.6, -0.1, y),
        econ: around(tops.economy, -0.75, -0.3, y), // the treasury fills on the way in, not after the charge   // the line closes into its V on the way in, no steps
        // Timed beats (see motion.js): where each starts, and past where it is hurried to its end.
        beats: {
          gate: y >= tops.persuade + 0.3 * vh,
          form: y >= tops.army - 0.45 * vh,
          leg1: y >= tops.army + 0.75 * vh,
          leg2: y >= tops.proof + 0.65 * vh,
        },
        rush: {
          gate: y >= tops.run - 0.6 * vh,
          form: y >= tops.army + 1.0 * vh,
          leg1: y >= tops.economy - 0.9 * vh,
          leg2: y >= tops.rules - 0.5 * vh,
        },
        tags: around(tops.army, -0.1, 0.35, y) * (1 - around(tops.army, 0.85, 1.05, y)),
      };
    },
  };
}
