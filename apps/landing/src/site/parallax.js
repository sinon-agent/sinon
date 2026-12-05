// Parallax: a layer over the scene and under the text, drawn in the same
// 2 px Bayer dots as the scene. Two things live in it:
//   - dust and embers in three depths, each sliding past faster than the
//     page scrolls (the nearest the fastest), so the scene reads as deep;
//   - a bank of dither smoke that sweeps past the camera on the way into two
//     chapters (bust → horse, and gate → soldiers), wiping one scene into
//     the next.
// Cream until the breach, then red, like everything else. Nothing is drawn
// with reduced motion.

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `
precision highp float;
uniform vec2 uRes;          // CSS px
uniform float uDpr, uScroll, uTime, uRed, uDust, uSmoke, uSmokeRed, uCell;
uniform vec3 uInk, uRedInk;

float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }

// 8×8 Bayer threshold, as in the scene's dither pass.
float bayer(vec2 cell) {
  float v = 0.;
  for (int i = 0; i < 3; i++) {
    float d = exp2(float(i));
    float bx = mod(floor(cell.x / d), 2.), by = mod(floor(cell.y / d), 2.);
    v += (2. * mod(bx + by, 2.) + by) * exp2(2. * float(2 - i));
  }
  return (v + .5) / 64.;
}

// One depth of dust: a grid of cells, each with at most one square grain,
// scrolled by speed × the page scroll and drifting a little on its own.
float dust(vec2 px, float grid, float speed, float size, float chance, float seed) {
  vec2 q = px + vec2(sin(uTime * .21 + seed) * 18., uScroll * speed + uTime * 9. * (1. + seed));
  vec2 id = floor(q / grid), f = q - id * grid;
  if (h21(id + seed) > chance) return 0.;
  vec2 at = (vec2(h21(id + seed + 3.1), h21(id + seed + 7.7)) * .8 + .1) * grid;
  float s = size * (.6 + .8 * h21(id + seed + 11.3));
  s = max(uCell, floor(s / uCell) * uCell);                 // whole dots, like the scene
  vec2 d = abs(floor(f / uCell) * uCell - floor(at / uCell) * uCell);
  float twinkle = .55 + .45 * sin(uTime * (1. + 2. * h21(id + seed)) + h21(id) * 6.28);
  return step(d.x, s * .5) * step(d.y, s * .5) * twinkle;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;   // CSS px, y down
  vec2 cell = floor(px / uCell);
  float th = bayer(cell);
  vec2 c = (cell + .5) * uCell;

  // Smoke: a soft band rising past the camera as uSmoke runs 0 → 1.
  float smoke = 0.;
  if (uSmoke > 0. && uSmoke < 1.) {
    vec2 uv = c / uRes.y;
    float cy = mix(1.55, -.55, uSmoke);
    float band = exp(-pow((uv.y - cy) / .34, 2.));
    // Puffs: big soft lumps with holes between them, ragged at the edges.
    float n = fbm(uv * 2.2 + vec2(uTime * .04, uSmoke * 1.2));
    float puff = clamp((n - .38) * 2.6, 0., 1.);
    // Never more than about half the dots: the scene stays seen through it.
    smoke = .55 * pow(band * puff, 1.4);
  }

  // Dust: far (slow, fine, dim), middle, near (fast, big, sparse).
  float far = dust(c, 46., .35, 2., .22, 1.) * .55;
  float mid = dust(c, 120., .75, 4., .2, 5.) * .8;
  float near = dust(c, 260., 1.5, 8., .16, 9.);
  float grains = max(max(far, mid), near) * uDust;

  vec3 ink = mix(uInk, uRedInk, uRed);
  vec3 smokeInk = mix(uInk, vec3(.66, .2, .16), uSmokeRed);
  if (smoke > th) { gl_FragColor = vec4(smokeInk, 1.); return; }
  if (grains > .5) { gl_FragColor = vec4(ink * (.7 + .3 * grains), 1.); return; }
  gl_FragColor = vec4(0.);
}`;

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const smooth = (a, b, v) => {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export function initParallax(stage, sections) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const canvas = document.createElement("canvas");
  canvas.className = "parallax";
  canvas.setAttribute("aria-hidden", "true");
  stage.after(canvas);
  const gl = canvas.getContext("webgl", {
    premultipliedAlpha: false,
    antialias: false,
    alpha: true,
  });
  if (!gl) return;

  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGL call, not a React hook
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  for (const n of [
    "uRes",
    "uDpr",
    "uScroll",
    "uTime",
    "uRed",
    "uDust",
    "uSmoke",
    "uSmokeRed",
    "uCell",
    "uInk",
    "uRedInk",
  ])
    U[n] = gl.getUniformLocation(prog, n);
  gl.uniform3fv(U.uInk, hex("#e5dbcb"));
  gl.uniform3fv(U.uRedInk, hex("#ff4a3d"));
  // The breach smoke takes the horse's dimmer red, so it sits behind the soldiers.
  gl.uniform1f(U.uCell, 2);

  let dpr = 1,
    W = 0,
    H = 0;
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth;
    H = innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  resize();
  addEventListener("resize", resize);

  // Where the smoke runs: just before each chapter, in viewport heights from
  // its top. It crosses the screen while the step glide passes through.
  const top = (el) => el.getBoundingClientRect().top + scrollY;
  const WIPES = [
    { el: sections.persuade, from: -0.62, to: 0.5, red: 0 },
    { el: sections.breach, from: -0.78, to: 0.12, red: 1 },
  ];

  let t0 = performance.now(),
    raf = 0;
  const frame = (now) => {
    raf = 0;
    if (document.hidden) return;
    const still = reduce.matches;
    canvas.style.visibility = still ? "hidden" : "";
    if (!still) {
      const y = scrollY;
      let smoke = 0,
        smokeRed = 0;
      for (const w of WIPES) {
        const a = top(w.el) + w.from * H,
          b = top(w.el) + w.to * H;
        if (y > a && y < b) {
          smoke = (y - a) / (b - a);
          smokeRed = w.red;
        }
      }
      const red = parseFloat(stage.style.getPropertyValue("--red")) || 0;
      // Dust fades in once the hero is left, so the bust stays as it was.
      const dust = smooth(0.08 * H, 0.6 * H, y);
      gl.uniform2f(U.uRes, W, H);
      gl.uniform1f(U.uDpr, dpr);
      gl.uniform1f(U.uScroll, y);
      gl.uniform1f(U.uTime, (now - t0) / 1000);
      gl.uniform1f(U.uRed, Math.min(1, red));
      gl.uniform1f(U.uDust, dust);
      gl.uniform1f(U.uSmoke, smoke);
      gl.uniform1f(U.uSmokeRed, smokeRed);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    raf = requestAnimationFrame(frame);
  };
  const wake = () => {
    if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
  };
  document.addEventListener("visibilitychange", wake);
  wake();
}
