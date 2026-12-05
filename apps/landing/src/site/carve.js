// The Spartan face, reshaped from the bust's own helmet. The scan's eye
// openings are two boxes; here their rims are moved (the vertices
// themselves, so the bevels and walls of the sculpture stay): each eye is
// tall beside the nose guard and short at its outer end, its top edge
// climbing to the nose and its bottom edge dropping towards it, as on a
// Spartan helmet. Only y moves, inside a band round the eyes; solid bronze
// in the band just stretches.
//
// Measured on the scan (bust units: base at 0, height 1, centred; the face
// is turned, so the right eye spans more x than the left):
const EYE = { top: 0.757, bottom: 0.731 };
const NOSE = { x: -0.0315, half: 0.0135 }; // the guard between the eyes
const OUTER = { left: 0.0525, right: 0.0685 }; // eye outer ends, as distance from the nose centre (the left reaches x -0.084)
const BAND = { lo: 0.695, hi: 0.771 }; // what may move (the slot below starts at 0.691; the brow at ~0.77)
const WIDEN = 0.017,
  ROOM = 0.035; // eyes reach this much further out; bronze beyond them gives way over ROOM
// The mouth slit below the nose guard (x -0.036…-0.020, from y 0.691 down to
// the helmet's lower edge at ~0.53): widened both ways, the cheeks giving way.
const MOUTH = { x: -0.028, half: 0.008, top: 0.693, bottom: 0.525, widen: 0.024, room: 0.042 };
// Its top edge (0.691, against the nose guard's tip) drops to here, so bronze
// separates the nose from the mouth; what lies above stretches up to 0.695.
const MOUTH_TOP = { from: 0.691, to: 0.691, fixed: 0.695 }; // (no longer lowered: the cut round the nose parts it from the mouth)
// The nose guard's tip hangs into the slit (x ~-0.029, y 0.679…0.691); it is
// drawn up into the bar so the mouth's top is one straight edge.
const TIP = { x: -0.029, half: 0.0045, fade: 0.003, bottom: 0.679 };
// The nose guard stands free: a cut runs round it from the eyes to the mouth,
// so it touches neither the eyes' lower rims, the cheeks nor the mouth. It
// keeps its width between the eyes and below them, then ends in a V.
// A straight bar down from between the eyes, ending in a V.
const NOSE_CUT = { x: -0.0315, half: 0.0165, vee: 0.625, tip: 0.603, bottom: 0.556, depth: 0.012 };
// The old tip (a narrow pendant, x -0.033…-0.025 below 0.691) is broadened to the bar's width as it is drawn down.
// Below BAR.top the scan's nose is cut away and a new bar stands in: straight,
// as wide as the guard, gently rounded across, ending in a V.
const BAR = {
  top: 0.7,
  overlap: 0.004,
  round: 0.004,
  wall: 0.0035,
  brow: 0.763,
  ridge: 0.0012,
  bend: 0.008,
  hammer: 0.0005,
  occ: 0.42,
  occVar: 0.3,
}; // the bar now runs from the brow (scan nose cut away between the eyes too)
const PENDANT = { x: -0.029, half: 0.004, top: 0.693, full: 0.687, scale: 1 }; // (unused: the lower nose is now a new bar)
// Longer: the guard's lower part (its old tip ended at 0.679) is drawn down.
const NOSE_PULL = { top: 0.712, from: 0.679, to: 0.679, half: 0.0065, fade: 0.003 };
// The brow over the eyes dips in a V towards the nose (its ridges ~0.008 lower
// there): lift that dip so the brow runs straight across.
const BROW = {
  x: -0.0325,
  half: 0.018,
  dip: 0.008,
  lo: 0.759,
  full: 0.767,
  hiFull: 0.808,
  hi: 0.824,
};
// Then smoothed: in the middle the brow's surface follows the plain bands either
// side (fitted per height), so it runs round like the rest, without the frown.
const SMOOTH = { outer: 0.044, lo: 0.7595, full: 0.764, hiFull: 0.818, hi: 0.825, win: 0.0015 };
// Every opening of the face (eyes, mouth, the cut round the nose) is one flat
// shadow: material 11, shaded the same from every angle.
const LINING = { gap: 0.005, reach: 4 }; // behind the face; cells past the cut
const SHADOW = 11,
  OPENINGS = { x0: -0.1, x1: 0.06, y0: 0.525, y1: 0.765 };
const LIFT = 0,
  DROP = 0.027; // at the nose: top edge up, bottom edge down

import * as THREE from "three";

export function carveFace(g) {
  const src = g.attributes.position.array,
    P = Float32Array.from(src);
  for (let k = 0; k < P.length; k += 3) {
    const x = P[k],
      y = P[k + 1];
    if (y > MOUTH.bottom - 0.01 && y < MOUTH.top + 0.008) {
      const w = Math.min(
        1,
        Math.max(0, Math.min(y - (MOUTH.bottom - 0.01), MOUTH.top + 0.008 - y) / 0.008),
      );
      const u = Math.abs(x - MOUTH.x),
        { half, widen, room } = MOUTH;
      let nu = u;
      if (u <= half) nu = (u * (half + widen)) / half;
      else if (u < half + room) nu = half + widen + ((u - half) * (room - widen)) / room;
      P[k] = x + Math.sign(x - MOUTH.x) * (nu - u) * w;
      // Lower the top edge, across the slit and a little either side of it.
      const wx = Math.min(1, Math.max(0, (half + widen + 0.014 - u) / 0.01));
      if (MOUTH_TOP.to < MOUTH_TOP.from && wx > 0 && y < MOUTH_TOP.fixed) {
        const { from, to, fixed } = MOUTH_TOP,
          lo = MOUTH.bottom - 0.01;
        // First draw the tip up (only right under the nose), then lower the slit's top.
        const wt = Math.min(1, Math.max(0, (TIP.half + TIP.fade - Math.abs(x - TIP.x)) / TIP.fade));
        let y1 = y;
        if (wt > 0 && y < from) {
          const up =
            y < TIP.bottom
              ? lo + ((y - lo) * (from - 0.0012 - lo)) / (TIP.bottom - lo)
              : from - 0.0012 + ((y - TIP.bottom) * 0.0012) / (from - TIP.bottom);
          y1 = y + (up - y) * wt;
        }
        const ny =
          y1 < from
            ? lo + ((y1 - lo) * (to - lo)) / (from - lo)
            : to + ((y1 - from) * (fixed - to)) / (fixed - from);
        P[k + 1] = y + (ny - y) * wx;
      }
    }
    if (y <= BAND.lo || y >= BAND.hi) continue;
    const u = Math.abs(x - NOSE.x),
      span = (x < NOSE.x ? OUTER.left : OUTER.right) - NOSE.half;
    if (u > NOSE.half + span + ROOM) continue;
    // 0 at the nose, 1 at the outer end; eased so the edges run straight.
    // 0 at the nose, 1 at the outer end.
    const t = Math.min(1, Math.max(0, (u - NOSE.half) / span));
    const top = EYE.top + LIFT * (1 - t),
      bottom = EYE.bottom - DROP * (1 - t);
    let ny;
    if (y < EYE.bottom)
      ny = BAND.lo + ((y - BAND.lo) * (bottom - BAND.lo)) / (EYE.bottom - BAND.lo);
    else if (y < EYE.top)
      ny = bottom + ((y - EYE.bottom) * (top - bottom)) / (EYE.top - EYE.bottom);
    else ny = top + ((y - EYE.top) * (BAND.hi - top)) / (BAND.hi - EYE.top);
    P[k + 1] = ny;
    // Wider: the eye stretches outwards and the bronze just past its end
    // makes room, at full strength across the eye's height, fading above and below.
    const wy = Math.min(
      1,
      Math.max(0, Math.min(y - (EYE.bottom - 0.024), EYE.top + 0.012 - y) / 0.01),
    );
    if (wy > 0) {
      const end = NOSE.half + span;
      let nu = u;
      if (u > NOSE.half && u <= end) nu = NOSE.half + ((u - NOSE.half) * (span + WIDEN)) / span;
      else if (u > end && u < end + ROOM) nu = end + WIDEN + ((u - end) * (ROOM - WIDEN)) / ROOM;
      P[k] = x + Math.sign(x - NOSE.x) * (nu - u) * wy;
    }
  }
  // The nose guard drawn down, after the eyes are shaped: its own column only,
  // from its old tip up to the eye band's lower edge.
  for (let k = 0; k < P.length; k += 3) {
    const y = P[k + 1],
      { top, from, to, half, fade } = NOSE_PULL;
    if (y < from - 0.0005 || y > top) continue;
    const w = Math.min(1, Math.max(0, (half + fade - Math.abs(src[k] - NOSE_CUT.x)) / fade));
    if (w > 0) P[k + 1] = y + (top - ((top - y) * (top - to)) / (top - from) - y) * w;
    // Broaden the pendant (only its own vertices), easing in below the nose.
    const sy = src[k + 1],
      sx = src[k];
    if (PENDANT.scale !== 1 && sy < PENDANT.top && Math.abs(sx - PENDANT.x) < PENDANT.half) {
      const e = Math.min(1, (PENDANT.top - sy) / (PENDANT.top - PENDANT.full));
      const target = NOSE_CUT.x + (sx - PENDANT.x) * PENDANT.scale;
      P[k] = sx + (target - sx) * e;
    }
  }
  for (let k = 0; k < P.length; k += 3) {
    const sy = src[k + 1],
      u = Math.abs(src[k] - BROW.x) / BROW.half;
    if (sy <= BROW.lo || sy >= BROW.hi || u >= 1) continue;
    const wy =
      sy < BROW.full
        ? (sy - BROW.lo) / (BROW.full - BROW.lo)
        : sy > BROW.hiFull
          ? (BROW.hi - sy) / (BROW.hi - BROW.hiFull)
          : 1;
    P[k + 1] += BROW.dip * (0.5 + 0.5 * Math.cos(Math.PI * u)) * wy;
  }
  const browN = [];
  {
    // A height map of the front-most surface (after the lift), then, row by row,
    // the middle is bridged from the band on the left to the band on the right
    // with a smooth curve that meets both in height and slope.
    const SN = g.attributes.normal.array,
      I = g.index.array,
      R = 0.0005,
      W = SMOOTH.outer,
      E = 0.006;
    const X0 = BROW.x - W - E - 0.004,
      X1 = BROW.x + W + E + 0.004,
      Y0 = SMOOTH.lo - 0.004,
      Y1 = SMOOTH.hi + 0.004;
    const NX = Math.ceil((X1 - X0) / R) + 1,
      NY = Math.ceil((Y1 - Y0) / R) + 1,
      H = new Float32Array(NX * NY).fill(-9);
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3,
        b = I[t + 1] * 3,
        c = I[t + 2] * 3;
      const ax = P[a],
        ay = P[a + 1],
        bx = P[b],
        by = P[b + 1],
        cx = P[c],
        cy = P[c + 1];
      const x0 = Math.min(ax, bx, cx),
        x1 = Math.max(ax, bx, cx),
        y0 = Math.min(ay, by, cy),
        y1 = Math.max(ay, by, cy);
      if (x1 < X0 || x0 > X1 || y1 < Y0 || y0 > Y1) continue;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-14) continue;
      for (
        let j = Math.max(0, Math.ceil((y0 - Y0) / R));
        j <= Math.min(NY - 1, Math.floor((y1 - Y0) / R));
        j++
      )
        for (
          let i = Math.max(0, Math.ceil((x0 - X0) / R));
          i <= Math.min(NX - 1, Math.floor((x1 - X0) / R));
          i++
        ) {
          const px = X0 + i * R,
            py = Y0 + j * R;
          const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d,
            l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d,
            l3 = 1 - l1 - l2;
          if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
          const z = l1 * P[a + 2] + l2 * P[b + 2] + l3 * P[c + 2],
            k = j * NX + i;
          if (z > H[k]) H[k] = z;
        }
    }
    const h = (x, y) => {
      const fi = (x - X0) / R,
        fj = (y - Y0) / R,
        i = Math.max(0, Math.min(NX - 2, Math.floor(fi))),
        j = Math.max(0, Math.min(NY - 2, Math.floor(fj))),
        u = fi - i,
        v = fj - j;
      return (
        (H[j * NX + i] * (1 - u) + H[j * NX + i + 1] * u) * (1 - v) +
        (H[(j + 1) * NX + i] * (1 - u) + H[(j + 1) * NX + i + 1] * u) * v
      );
    };
    // The bridge at height y, offset d from the middle: Hermite between the two sides.
    const bridge = (d, y) => {
      const xl = BROW.x - W,
        xr = BROW.x + W;
      const zl = h(xl, y),
        zr = h(xr, y),
        ml = (zl - h(xl - E, y)) / E,
        mr = (h(xr + E, y) - zr) / E;
      const s = (d + W) / (2 * W),
        L = 2 * W,
        s2 = s * s,
        s3 = s2 * s;
      return (
        (2 * s3 - 3 * s2 + 1) * zl +
        (s3 - 2 * s2 + s) * L * ml +
        (-2 * s3 + 3 * s2) * zr +
        (s3 - s2) * L * mr
      );
    };
    for (let k = 0; k < P.length; k += 3) {
      const y = P[k + 1],
        d = P[k] - BROW.x;
      if (y <= SMOOTH.lo || y >= SMOOTH.hi || Math.abs(d) >= W) continue;
      if (P[k + 2] < h(P[k], y) - 0.004) continue; // not the outer skin
      const wy =
        y < SMOOTH.full
          ? (y - SMOOTH.lo) / (SMOOTH.full - SMOOTH.lo)
          : y > SMOOTH.hiFull
            ? (SMOOTH.hi - y) / (SMOOTH.hi - SMOOTH.hiFull)
            : 1;
      const wx = Math.min(1, (W - Math.abs(d)) / 0.004),
        w = Math.min(wx, wy),
        t = w * w * (3 - 2 * w);
      P[k + 2] += (bridge(d, y) - P[k + 2]) * t;
      const e = 0.0008,
        zx = (bridge(d + e, y) - bridge(d - e, y)) / (2 * e),
        zy = (bridge(d, y + e) - bridge(d, y - e)) / (2 * e);
      const l = Math.hypot(zx, zy, 1),
        sg = Math.sign(SN[k + 2]) || 1;
      browN.push([k, (-sg * zx) / l, (-sg * zy) / l, sg / l, t]);
    }
  }
  // The bar between nose and mouth is made of the slit's old top wall, which
  // runs back into the helmet: bring it forward, flush with the face above.
  const MAT = Float32Array.from(g.attributes.aMat.array),
    OCC = Float32Array.from(g.attributes.aOcc.array);
  let zf = -Infinity;
  for (let k = 0; k < P.length; k += 3)
    if (src[k + 1] > 0.698 && src[k + 1] < 0.706 && Math.abs(src[k] - MOUTH.x) < 0.012)
      zf = Math.max(zf, src[k + 2]);
  for (let k = 0; k < P.length; k += 3) {
    const ny = P[k + 1],
      u = Math.abs(P[k] - MOUTH.x),
      lim = MOUTH.half + MOUTH.widen;
    if (
      MOUTH_TOP.to < MOUTH_TOP.from &&
      ny > MOUTH_TOP.to + 0.0015 &&
      ny < MOUTH_TOP.fixed &&
      u < lim &&
      P[k + 2] < zf - 0.003
    ) {
      // Front at the bar's middle; its lower edge turns back into the slit.
      const edge = Math.min(1, (ny - MOUTH_TOP.to - 0.0015) / 0.003);
      P[k + 2] = P[k + 2] + (zf - 0.003 - P[k + 2]) * edge;
      if (edge > 0.5) {
        MAT[k / 3] = 1;
        OCC[k / 3] = 0.25;
      } // bronze, out in the light
    }
  }
  for (let i = 0; i < MAT.length; i++) {
    const x = P[i * 3],
      y = P[i * 3 + 1];
    if (MAT[i] === 7 && x > OPENINGS.x0 && x < OPENINGS.x1 && y > OPENINGS.y0 && y < OPENINGS.y1)
      MAT[i] = SHADOW;
  }
  // The stretched bar between nose and mouth kept the scan's normals (facing
  // down, into shadow); light it as the surface it now is.
  const tmp = new THREE.BufferGeometry();
  tmp.setAttribute("position", new THREE.BufferAttribute(P, 3));
  tmp.setIndex(g.index);
  tmp.computeVertexNormals();
  const N = Float32Array.from(g.attributes.normal.array),
    M = tmp.attributes.normal.array;
  for (let k = 0; k < N.length; k += 3) {
    const x = src[k],
      y = src[k + 1];
    if (
      y > MOUTH.bottom &&
      y < MOUTH_TOP.fixed &&
      Math.abs(x - MOUTH.x) < MOUTH.half + MOUTH.room &&
      P[k + 1] > MOUTH_TOP.to - 0.002
    ) {
      N[k] = M[k];
      N[k + 1] = M[k + 1];
      N[k + 2] = M[k + 2];
    } else if (y > BROW.lo && y < SMOOTH.hi && Math.abs(x - BROW.x) < SMOOTH.outer + 0.002) {
      N[k] = M[k];
      N[k + 1] = M[k + 1];
      N[k + 2] = M[k + 2];
    } // the lifted brow
  }
  for (const [k, nx, ny, nz, t] of browN) {
    const a = N[k] + (nx - N[k]) * t,
      b = N[k + 1] + (ny - N[k + 1]) * t,
      c = N[k + 2] + (nz - N[k + 2]) * t,
      l = Math.hypot(a, b, c);
    N[k] = a / l;
    N[k + 1] = b / l;
    N[k + 2] = c / l;
  }
  // The cut: below the eyes, above and across the mouth's width, minus the nose.
  const bottomAt = (x) => {
    const u = Math.abs(x - NOSE.x),
      span = (x < NOSE.x ? OUTER.left : OUTER.right) - NOSE.half;
    return EYE.bottom - DROP * (1 - Math.min(1, Math.max(0, (u - NOSE.half) / span)));
  };
  const noseHalf = (y) => 0 * y;
  const _unused = (y) =>
    y < BAR.top
      ? 0
      : y >= NOSE_CUT.vee
        ? NOSE_CUT.half
        : Math.max(0, (NOSE_CUT.half * (y - NOSE_CUT.tip)) / (NOSE_CUT.vee - NOSE_CUT.tip));
  const mouthHalf = MOUTH.half + MOUTH.widen;
  const cutHalf = (y) =>
    y >= 0.62 ? mouthHalf : mouthHalf * Math.max(0, (y - 0.555) / (0.62 - 0.555)); // in the mouth, narrowing with it to the chin
  const SCAN_NOSE = 0.0225; // the scan's nose with its bevels, either side of its centre
  const inCut = (x, y) =>
    y > NOSE_CUT.bottom &&
    y < (Math.abs(x - NOSE_CUT.x) < SCAN_NOSE ? EYE.top + 0.001 : bottomAt(x) + 0.003) &&
    Math.abs(x - MOUTH.x) < cutHalf(y) &&
    Math.abs(x - NOSE_CUT.x) >= noseHalf(y);
  const I = g.index.array,
    keep = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3,
      b = I[t + 1] * 3,
      c = I[t + 2] * 3;
    const cx = (P[a] + P[b] + P[c]) / 3,
      cy = (P[a + 1] + P[b + 1] + P[c + 1]) / 3,
      cz = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    if (cz > zf - 0.02 && inCut(cx, cy)) continue;
    keep.push(I[t], I[t + 1], I[t + 2]);
  }
  const barHalf = (y) =>
    y >= NOSE_CUT.vee
      ? NOSE_CUT.half
      : Math.max(0, (NOSE_CUT.half * (y - NOSE_CUT.tip)) / (NOSE_CUT.vee - NOSE_CUT.tip));
  let zn = -Infinity;
  for (let k = 0; k < P.length; k += 3)
    if (Math.abs(P[k + 1] - BAR.top - 0.003) < 0.003 && Math.abs(P[k] - NOSE_CUT.x) < NOSE_CUT.half)
      zn = Math.max(zn, P[k + 2]);
  // A dark lining behind the cut, as inside the other openings.
  const S = 0.001,
    lp = [],
    ln_ = [],
    lm = [],
    lo = [];
  const quad = (p, n, m, o) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      lp.push(...p[i]);
      ln_.push(...n[i]);
      lm.push(m);
      lo.push(Array.isArray(o) ? o[i] : o);
    }
  };
  const x0 = MOUTH.x - mouthHalf,
    y0 = NOSE_CUT.bottom - 0.004,
    nx = Math.ceil((2 * mouthHalf) / S),
    ny = Math.ceil((EYE.top + 0.004 - y0) / S),
    zl = zf - NOSE_CUT.depth;
  const back = [0, 0, 1];
  // The shadow follows the face's own surface (as it was before the cut) just
  // behind it, and reaches a little past the cut under the face: a turned head
  // sees shadow through the openings, never the sheet's edge or what is behind.
  const H = new Float32Array((nx + 1) * (ny + 1)).fill(-9);
  {
    const I = g.index.array,
      NXH = nx + 1,
      NYH = ny + 1;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3,
        b = I[t + 1] * 3,
        c = I[t + 2] * 3;
      const ax = P[a],
        ay = P[a + 1],
        bx = P[b],
        by = P[b + 1],
        cx = P[c],
        cy = P[c + 1];
      const xa = Math.min(ax, bx, cx),
        xb = Math.max(ax, bx, cx),
        ya = Math.min(ay, by, cy),
        yb = Math.max(ay, by, cy);
      if (xb < x0 || xa > x0 + nx * S || yb < y0 || ya > y0 + ny * S) continue;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-14) continue;
      for (
        let j = Math.max(0, Math.ceil((ya - y0) / S));
        j <= Math.min(NYH - 1, Math.floor((yb - y0) / S));
        j++
      )
        for (
          let i = Math.max(0, Math.ceil((xa - x0) / S));
          i <= Math.min(NXH - 1, Math.floor((xb - x0) / S));
          i++
        ) {
          const px = x0 + i * S,
            py = y0 + j * S;
          const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d,
            l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d,
            l3 = 1 - l1 - l2;
          if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
          const z = l1 * P[a + 2] + l2 * P[b + 2] + l3 * P[c + 2],
            k = j * NXH + i;
          if (z > H[k]) H[k] = z;
        }
    }
  }
  const lz = (i, j) => {
    const f = H[j * (nx + 1) + i];
    return f > -1 ? Math.max(f - LINING.gap, zl - 0.02) : zl;
  };
  const D = LINING.reach;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * S,
        y = y0 + (j + 0.5) * S;
      let near = false;
      for (let q = -D; q <= D && !near; q++)
        for (let r = -D; r <= D && !near; r++) near = inCut(x + q * S, y + r * S);
      if (!near) continue;
      const xa = x0 + i * S,
        ya = y0 + j * S;
      quad(
        [
          [xa, ya, lz(i, j)],
          [xa + S, ya, lz(i + 1, j)],
          [xa + S, ya + S, lz(i + 1, j + 1)],
          [xa, ya + S, lz(i, j + 1)],
        ],
        [back, back, back, back],
        SHADOW,
        0,
      );
    }
  // What of the head inside shows through (the chin, in the mouth) is shadow too.
  for (let i = 0; i < MAT.length; i++)
    if (MAT[i] === 0 && inCut(P[i * 3], P[i * 3 + 1])) MAT[i] = SHADOW;
  // The new nose bar: rows down from just above the cut to the V's point; each
  // row is a strip across, its front rounded, with short walls back at the sides.
  // Its surface: rounded across with a low ridge down the middle, bending back
  // into the face towards the tip, and lightly hammered like the bronze around it.
  const RS = 0.0008,
    cols = 12,
    ZC = NOSE_CUT.x,
    ZH = NOSE_CUT.half;
  const bzy = (x, y) => {
    const u = (x - ZC) / ZH,
      v = (BAR.brow - y) / (BAR.brow - NOSE_CUT.tip);
    const ham =
      (BAR.hammer *
        (Math.sin(x * 900 + y * 310) +
          Math.sin(-x * 520 + y * 1130 + 1.3) +
          Math.sin(x * 230 + y * 1720 + 2.1))) /
      3;
    return (
      zn - BAR.round * u * u + BAR.ridge * (1 - Math.min(1, Math.abs(u))) - BAR.bend * v * v + ham
    );
  };
  // Shade in the hollows of the hammering, a little darker towards the sides.
  const boc = (x, y) =>
    BAR.occ +
    BAR.occVar *
      (0.5 * (Math.sin(x * 760 + y * 520 + 0.7) * Math.sin(-x * 410 + y * 1390 + 2.4)) +
        0.35 * ((x - ZC) / ZH) ** 2);
  const bny = (x, y) => {
    const e = 0.0003,
      zx = (bzy(x + e, y) - bzy(x - e, y)) / (2 * e),
      zy = (bzy(x, y + e) - bzy(x, y - e)) / (2 * e),
      l = Math.hypot(zx, zy, 1);
    return [-zx / l, -zy / l, 1 / l];
  };
  for (let y1 = BAR.brow; y1 > NOSE_CUT.tip; y1 -= RS) {
    const y2 = Math.max(NOSE_CUT.tip, y1 - RS),
      h1 = barHalf(y1),
      h2 = barHalf(y2);
    for (let c = 0; c < cols; c++) {
      const f1 = -1 + (2 * c) / cols,
        f2 = -1 + (2 * (c + 1)) / cols;
      const a1 = NOSE_CUT.x + f1 * h1,
        b1 = NOSE_CUT.x + f2 * h1,
        a2 = NOSE_CUT.x + f1 * h2,
        b2 = NOSE_CUT.x + f2 * h2;
      const p1 = ZC + f1 * ZH,
        p2 = ZC + f2 * ZH;
      quad(
        [
          [a2, y2, bzy(p1, y2)],
          [b2, y2, bzy(p2, y2)],
          [b1, y1, bzy(p2, y1)],
          [a1, y1, bzy(p1, y1)],
        ],
        [bny(p1, y2), bny(p2, y2), bny(p2, y1), bny(p1, y1)],
        1,
        [boc(p1, y2), boc(p2, y2), boc(p2, y1), boc(p1, y1)],
      );
    }
    for (const sgn of [-1, 1]) {
      const xa = ZC + sgn * h1,
        xb = ZC + sgn * h2,
        z1 = bzy(ZC + sgn * ZH, y1),
        z2 = bzy(ZC + sgn * ZH, y2),
        n = [sgn, 0, 0];
      // Thin sides, bronze like the face of the bar (a deep dark side read as a
      // second, shadow nose once the head turns).
      quad(
        [
          [xb, y2, z2],
          [xa, y1, z1],
          [xa, y1, z1 - BAR.wall],
          [xb, y2, z2 - BAR.wall],
        ],
        [n, n, n, n],
        1,
        0.35,
      );
    }
  }
  const lining = new THREE.BufferGeometry(),
    ln = lp.length / 3;
  lining.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
  lining.setAttribute("normal", new THREE.Float32BufferAttribute(ln_, 3));
  lining.setAttribute("aMat", new THREE.Float32BufferAttribute(lm, 1));
  lining.setAttribute("aOcc", new THREE.Float32BufferAttribute(lo, 1));
  for (const k of ["aLeg", "aArm", "aJaw"])
    lining.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(ln), 1));
  for (const k of ["aBone", "aBoneW"])
    lining.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(ln * 4), 4));
  const extra = { index: new THREE.BufferAttribute(new Uint32Array(keep), 1), lining };
  return {
    position: new THREE.BufferAttribute(P, 3),
    normal: new THREE.BufferAttribute(N, 3),
    aMat: new THREE.BufferAttribute(MAT, 1),
    aOcc: new THREE.BufferAttribute(OCC, 1),
    ...extra,
  };
}
