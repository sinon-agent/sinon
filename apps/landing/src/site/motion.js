// Motion: the loop. It eases the story numbers from scroll.js, sways the
// camera a little with the pointer, and hands the result to the cloud. The
// metal flows and the bust turns, so it runs every frame while the tab is
// visible; with reduced motion it draws one still frame on each change.

import { HORSE } from "./shapes.js";
import { Spring } from "./spring.js";

// Spring settings (unit mass): stiffness k, damping c.
const STORY = { k: 26, c: 10 };
const POSE = { k: 30, c: 11 };
const FLOAT = { k: 10, c: 6 };

// Camera shots, indexed by the 'cam' number from scroll.js. T is the point
// looked at, d the distance, az/el the orbit (az 0 = from the gate side,
// negative = round toward the head), sx/sy where T lands on screen (NDC), so
// the subject sits opposite the text column.
const SHOTS = [
  // Persuade: from inside Troy, the gate shut; it opens and the horse is wheeled in.
  { T: [HORSE.gateway.x, 4.4, 0], d: 34, az: -1.05, el: 0.1, sx: 0, sy: 0 }, // 0 hero (the bust is in front)
  { T: [HORSE.gateway.x, 4.0, 0], d: 25, az: -1.05, el: 0.1, sx: 0.36, sy: -0.04 }, // 1 Troy's gate, shut
  { T: [1.6, 2.6, 0], d: 15, az: -0.6, el: 0.08, sx: 0.32, sy: -0.06 }, // 2 the horse coming in through it
  { T: [0.0, 2.42, 0.8], d: 3.9, az: 0.15, el: 0.04, sx: 0.36, sy: 0 }, // 3 the gate
  { T: [0.0, 1.0, 1.8], d: 7.8, az: 0.04, el: 0.08, sx: -0.4, sy: 0.02 }, // 4 soldiers out, seen low
  // From here on the camera moves one way only: it keeps turning toward the
  // front (az falls), comes in until the rules, then backs out to the end.
  // The army: in front of the V, close, all nine and their names, Agamemnon at the point.
  {
    T: [HORSE.vee[0], 0.42, 2 * HORSE.vee[2] - HORSE.stop1[2]],
    d: 3.9,
    az: 0,
    el: 0.08,
    sx: -0.04,
    sy: 0.22,
  }, // centred by the line's mass (shields ride on the right), not his head  // 5 the army: in front of the V
  // Proof and treasury, mirrored: the chest from the front right, then the coins
  // from the front left, each up front with the charge behind it.
  {
    T: [HORSE.stop1[0] + 1.9, 0.3, HORSE.stop1[2] + 0.2],
    d: 3.3,
    az: 0.58,
    el: 0.3,
    sx: -0.42,
    sy: -0.2,
  }, // 6 the canary chests: up front, the soldiers and the horse behind
  {
    T: [HORSE.hoard[0], 0.3, HORSE.hoard[2] - 0.4],
    d: 3.3,
    az: -0.36,
    el: 0.26,
    sx: -0.44,
    sy: -0.12,
  }, // 7 the treasury
  // Rules: the hero at a few paces, then in, head on.
  { T: [HORSE.heroFeet[0], 0.5, HORSE.heroFeet[2]], d: 2.4, az: -0.38, el: 0.08, sx: -0.32, sy: 0 }, // 8 the hero at a few paces
  {
    T: [HORSE.heroFeet[0], 0.54, HORSE.heroFeet[2]],
    d: 1.0,
    az: -0.4,
    el: 0.02,
    sx: -0.3,
    sy: -0.06,
  }, // 9 head on: the hero, the charge behind him
  // For agents: up and back over the whole camp: horse, gate, army, chest and treasury.
  {
    T: [HORSE.heroFeet[0], 1.4, HORSE.heroFeet[2] - 0.3],
    d: 6.6,
    az: -Math.PI,
    el: 0.08,
    sx: -0.34,
    sy: -0.02,
  }, // 10 round behind the soldiers, where they stand
  // The finale: further back still, the horse before the walls of Troy, the moon over them.
  { T: [-0.6, 3.0, -1.5], d: 18, az: -0.45 - 2 * Math.PI, el: 0.1, sx: -0.3, sy: -0.02 }, // 11 Troy at night (on round the same way)
];
const KEYS = ["d", "az", "el", "sx", "sy"];
// Phones: the subject sits high and centred, with more room round it.
const PHONE = { sx: 0, sy: 0.3, d: 1.8, finSx: 0.45, finSy: -0.08 };
const PHONE_LOOK = { x: -1.0, y: 0.7 }; // a little to the left and up

// On wide screens the right-hand text sits further right (against the edge), so
// the subject moves over into the room it leaves: shiftR, set from the layout.
let shiftR = 0;
function shot(c, phone) {
  const i = Math.min(Math.floor(c), SHOTS.length - 2),
    f = c - i;
  const a = SHOTS[i],
    b = SHOTS[i + 1];
  const out = { T: a.T.map((v, k) => lerp(v, b.T[k], f)) };
  for (const k of KEYS)
    out[k] = k === "d" ? Math.exp(lerp(Math.log(a.d), Math.log(b.d), f)) : lerp(a[k], b[k], f);
  if (out.sx < 0) out.sx += shiftR * Math.min(1, -out.sx / 0.3);
  if (phone && c > 0.5) {
    // The army's V is wider than a phone is tall: back off further and lift it, so all nine
    // stand whole above the card (which sits low on a phone, see globals.css).
    const army = i === 5 ? 1 - f : i === 4 ? f : 0;
    // The finale: the bust centred over the card, where the hero has it.
    const fin = i >= 11 ? 1 : i === 10 ? f : 0;
    out.sx = PHONE.sx + PHONE.finSx * fin;
    out.sy = PHONE.sy + 0.02 * army + PHONE.finSy * fin;
    out.d *= PHONE.d * (1 + 0.15 * army);
  }
  return out;
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

export function initMotion(cloud, scroll, { header, stage } = {}) {
  const mqReduce = matchMedia("(prefers-reduced-motion: reduce)");
  const mqFine = matchMedia("(hover: hover) and (pointer: fine)");
  const col = document.querySelector(".screen--right .screen__col");
  const measure = () => {
    if (col) shiftR = clamp(col.getBoundingClientRect().left / innerWidth - 1 + 0.37, 0, 0.18);
  };
  measure();
  addEventListener("resize", measure);

  const STORY_KEYS = [
    "cam",
    "morph",
    "door",
    "exit",
    "red",
    "hero",
    "rules",
    "tags",
    "proof",
    "troy",
    "gateGone",
    "invite",
    "horseAway",
    "sinonBack",
    "fin",
    "vform",
    "econ",
  ];
  const s = {
    cam: new Spring(0, { k: 22, c: 9.4 }),
    morph: new Spring(0, STORY),
    door: new Spring(0, { k: 22, c: 9.4 }),
    exit: new Spring(0, { k: 18, c: 8.5 }),
    red: new Spring(0, POSE),
    hero: new Spring(0, POSE),
    rules: new Spring(0, POSE),
    tags: new Spring(0, POSE),
    vform: new Spring(0, { k: 18, c: 8.5 }),
    econ: new Spring(0, { k: 18, c: 8.5 }),
    proof: new Spring(0, POSE),
    troy: new Spring(0, POSE),
    gateGone: new Spring(0, POSE),
    invite: new Spring(0, { k: 14, c: 7.5 }),
    horseAway: new Spring(0, POSE),
    sinonBack: new Spring(0, POSE),
    fin: new Spring(0, { k: 18, c: 8.5 }), // a beat behind the scroll, so the flow can be watched; short, since the scene is held while it runs
    fx: new Spring(0, FLOAT),
    fy: new Spring(0, FLOAT),
  };
  const all = Object.values(s);
  const pointer = { on: false, x: 0, y: 0 };
  let time = 0,
    raf = 0,
    last = 0;
  // Timed beats: once the page reaches one it plays out in time, not with the
  // scroll, so it can be watched: Troy's gate opening and the horse wheeled in,
  // and the two legs of the charge. Scrolling back plays them backwards; going
  // on past one before it is over hurries it to its end.
  // form: in the army chapter the soldiers walk from their line into the V.
  const BEATS = { gate: 3.0, form: 4.5, leg1: 2.3, leg2: 2.7 }; // the army walks into its V; both legs of the charge are a run
  const clock = { gate: 0, form: 0, leg1: 0, leg2: 0 };
  // The stride follows the ground covered (no sliding feet): one full cycle
  // (two steps) per STRIDE of ground. The run eases in and out with the speed.
  const STRIDE = 0.62,
    LEG1 = HORSE.stop1[2] - HORSE.vee[2],
    LEG2 = Math.hypot(HORSE.heroFeet[0] - HORSE.stop1[0], HORSE.heroFeet[2] - HORSE.stop1[2]);
  let runPhase = 0,
    runAmt = 0,
    lastDist = 0;
  const ease = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  };
  // Run speed profile: a quick start, steady in the middle, a short pull-up.
  const runEase = (x) => {
    x = clamp(x, 0, 1);
    const a = 0.22,
      b = 0.2;
    const v = 1 / (1 - a / 2 - b / 2);
    if (x < a) return (v * x * x) / (2 * a);
    if (x > 1 - b) {
      const r = 1 - x;
      return 1 - (v * r * r) / (2 * b);
    }
    return v * (a / 2 + x - a);
  };

  function wake() {
    if (raf || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1);
    last = now;
    const still = mqReduce.matches;

    const t = scroll.at(scrollY);
    for (const k of STORY_KEYS) s[k].t = t[k];
    const live = pointer.on && mqFine.matches && !still;
    // No pointer to follow on a phone: the bust holds a turned pose instead of looking straight on.
    const rest = !mqFine.matches && !still ? PHONE_LOOK : { x: 0, y: 0 };
    s.fx.t = live ? pointer.x : rest.x;
    s.fy.t = live ? pointer.y : rest.y;

    if (still) for (const sp of all) sp.snap();
    else {
      for (const sp of all) sp.step(dt);
      time += dt;
    }
    // The flow's last few percent move no dot you can see, but while it runs the scene is a held
    // picture that cannot follow the pointer: end it there, so Sinon looks round straight away.
    if ((t.fin >= 1 && s.fin.x > 0.95) || (t.fin <= 0 && s.fin.x < 0.05)) s.fin.snap();
    const finP = clamp(s.fin.x, 0, 1),
      finT = t.fin; // follows the scroll

    for (const k in BEATS) {
      const on = t.beats[k],
        rush = t.rush[k];
      if (still) clock[k] = on ? BEATS[k] : 0;
      else clock[k] = clamp(clock[k] + dt * (on ? (rush ? 4 : 1) : -(rush ? 4 : 1.6)), 0, BEATS[k]);
    }
    // Troy's gate: shut a moment, swings open, then the horse is wheeled in.
    const g = clock.gate;
    const gateOpen = ease((g - 0.3) / 1.0),
      roll = ease((g - 1.0) / 2.0);
    // The charge, one leg after the other.
    const p1 = runEase(clock.leg1 / BEATS.leg1),
      p2 = runEase(clock.leg2 / BEATS.leg2);
    const vform = clamp(s.vform.x, 0, 1);
    const dist = p1 * LEG1 + p2 * LEG2; // the V forms with the scroll, without steps
    if (dt > 0) {
      const speed = Math.abs(dist - lastDist) / dt; // world units per second
      // Only the charge, to the chest and on, is run.
      runPhase += ((dist - lastDist) / STRIDE) * Math.PI * 2;
      const target = clamp(speed / 1.2, 0, 1);
      runAmt += (target - runAmt) * (1 - Math.exp(-dt / 0.25));
    }
    if (still) runAmt = 0;
    lastDist = dist;

    const phone = cloud.width / cloud.height < 0.8;
    const f = 1 - Math.min(Math.max(1 - s.morph.x, 0), 1); // the scene sways a little once the bust is gone
    // Gate to finale: every dither dot of the gate and the army flows across
    // to a place in the finale (cloud.js morph). Both ends are held still
    // pictures, taken as the flow starts; the live scene takes over at the end.
    const after = finP > 0.5 ? 1 : 0;
    const camAt = Math.max(0, s.cam.x);
    const calm = 1 - clamp(s.tags.x, 0, 1); // the army holds still for its roll call
    const state = (aft) => {
      const view = shot(finP > 0 || finT ? (aft ? 11 : Math.min(camAt, 10)) : camAt, phone);
      view.az += s.fx.x * 0.05 * f * (1 - s.hero.x * 0.6) * calm;
      view.el += s.fy.x * 0.03 * f * calm;
      return {
        view,
        still,
        // The bust looks where the pointer is (head turned, chin up or down).
        bust: { yaw: 0.3 + s.fx.x * 0.6, pitch: -s.fy.x * 0.22, roll: -s.fx.x * 0.04 },
        heroTurn: { yaw: s.fx.x * 0.22 * s.hero.x, pitch: -s.fy.x * 0.06 * s.hero.x },
        morph: s.morph.x,
        door: clamp(s.door.x, 0, 1),
        exit: s.exit.x,
        red: s.red.x,
        charge: p1,
        hero: clamp(s.hero.x, 0, 1),
        dim: s.rules.x * 0.08 + (phone ? 0.2 * f : 0),
        time,
        runPhase,
        runAmt,
        tags: clamp(s.tags.x, 0, 1),
        vform,
        // The chest stands open from the start; the treasury fills as the chapter comes in.
        proof: clamp(s.proof.x, 0, 1),
        lid: 1,
        econ: clamp(s.econ.x, 0, 1),
        // Before the flow the gate, after it Sinon before Troy.
        fin: 0,
        troy: aft,
        charge2: p2,
        roll,
        gateGone: Math.max(clamp(s.gateGone.x, 0, 1), aft),
        gateFront: t.gateFront && !aft ? 1 : 0,
        coinsLive: t.coinsLive,
        invite: clamp(s.invite.x, 0, 1),
        horseAway: clamp(s.horseAway.x, 0, 1) * (1 - aft),
        sinonBack: aft,
        gateOpen: t.gateFront ? clamp(s.invite.x, 0, 1) * 0.85 : gateOpen,
      };
    };
    const flowing = !still && finP > 0.002 && finP < 0.998;
    if (flowing && !cloud.flowReady()) {
      cloud.update(state(0));
      cloud.snapshot(0);
      cloud.update(state(1));
      cloud.snapshot(1);
      cloud.buildFlow();
    }
    if (!flowing) cloud.dropFlow();
    const view = state(after).view;
    cloud.update(state(after));
    cloud.flow(flowing ? finP : -1);
    cloud.render(dt, { sim: !still });

    header?.setBreach(s.red.x > 0.5);
    if (stage) {
      stage.style.setProperty("--red", s.red.x.toFixed(3));
      stage.style.setProperty("--rx", `${((view.sx + 1) * 50).toFixed(1)}%`);
    }
    if (!still) wake();
  }

  addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch") return;
      pointer.on = true;
      pointer.x = (e.clientX / innerWidth) * 2 - 1;
      pointer.y = 1 - (e.clientY / innerHeight) * 2;
    },
    { passive: true },
  );
  addEventListener("pointerout", (e) => {
    if (!e.relatedTarget) pointer.on = false;
  });

  addEventListener("scroll", wake, { passive: true });
  cloud.onResize = wake;
  mqReduce.addEventListener("change", wake);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelAnimationFrame(raf);
      raf = 0;
    } else wake();
  });

  // Put the scene straight into the pose of the current scroll, with no travel: on load, and
  // when the logo sends the page back to the top under the loading screen.
  function reset() {
    const t0 = scroll.at(scrollY);
    for (const k of STORY_KEYS) {
      s[k].t = t0[k];
      s[k].snap();
    }
    s.fx.snap();
    s.fy.snap();
    // Beats already passed are over; one the page opens on plays from its start.
    for (const k in BEATS) clock[k] = t0.rush[k] ? BEATS[k] : 0;
    runAmt = 0;
    wake();
  }
  reset();

  return { wake, reset };
}
