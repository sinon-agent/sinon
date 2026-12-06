// Cloud: the renderer. Whole meshes, lit as liquid metal, then turned into
// dots: a two-tone 8×8 Bayer dither (cream dots on the dark page), and a
// "disintegrate" pass where the moving cursor knocks the dots out of place
// as tiny square particles that drift, swirl and spring back.
//
// The scene is first the bust of Sinon (a helmeted soldier, from the same
// statue scan as the ranks), held in front of the camera and turning to
// follow the pointer, then
// the Trojan horse in the world: the horse with its belly gate, the cavity
// behind it, the rope ladder and nine soldiers. Between the two, the dots
// blow apart in a storm and settle again as the horse.
//
// Each frame: 3D pass (MSAA) → dither → burst + lag simulation → display.

import * as THREE from "three";
import { carveFace } from "./carve.js";
import { HM, HORSE, parseMesh, RIG, unpackMesh } from "./shapes.js";

// Camera: a long lens keeps the bust from bulging.
const FOV = 30;
const TAN = Math.tan(((FOV / 2) * Math.PI) / 180);
// The bust lives in camera space, this far in front of the lens.
const CAM_Z = 10;
const VIEW_H = 2 * CAM_Z * TAN;
// Bust height as a share of the viewport height, and how far its base sinks below the bottom.
const SIZE = 0.86;
const BLEED = 0.12;
const WIDE = 1.3,
  WIDE_PHONE = 1.5;
// Where the head is on the bust (bust units: base at 0, height 1), for the title's window.
const HEAD = { x: 0, y: 0.62, z: 0.05, w: 0.34, h: 0.5 };

// Dots: 2 CSS px Bayer cells; particles a little smaller.
const DOT_CSS = 2;
const PARTICLE = 0.0015; // of the canvas height
const FINALE = { x: 0.16, scale: 0.9 }; // Sinon's place in the finale: shifted left, a touch smaller
const RADIUS = 0.09; // cursor reach, of the canvas height
const RECOVER = 0.7; // seconds to spring back

// Colours.
const INK = new THREE.Color("#E5DBCB");
const RED = new THREE.Color("#ff4a3d"); // soldiers, always
const RED_DIM = new THREE.Color("#a8322a"); // the horse once the breach is on, a step behind them
const GLOW = new THREE.Color("#FFE2B8");

// ---------- Shaders ----------

// Liquid metal: an animated height field bends the
// normal, a studio of soft bands is reflected, ACES and sRGB at the end.
const metalVert = /* glsl */ `
  attribute float aMat, aOcc, aLeg, aArm, aJaw;
  attribute vec4 aBone, aBoneW;
  uniform mat4 uBones[11];
  uniform int uKind;                // 0 plain, 1 horse (gate swings), 2 ladder, 3 soldier (runs)
  uniform float uRun, uPhase;       // soldier: how much it runs 0…1, and where in the stride
  uniform float uDoorA, uHingeY, uHingeZ, uUnroll;
  uniform vec3 uLadTop, uLadBot;
  uniform float uLocalScale;
  varying vec3 vN, vV, vLocal, vObj;
  varying float vMat, vOcc;
  // Rotate point and normal about an axis through o (+ angle: right-handed).
  void rotX(inout vec3 p, inout vec3 n, vec3 o, float a) {
    float c = cos(a), s = sin(a); vec3 r = p - o;
    p = o + vec3(r.x, r.y * c - r.z * s, r.y * s + r.z * c);
    n = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
  }
  void rotY(inout vec3 p, inout vec3 n, vec3 o, float a) {
    float c = cos(a), s = sin(a); vec3 r = p - o;
    p = o + vec3(r.x * c + r.z * s, r.y, -r.x * s + r.z * c);
    n = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
  }
  void rotZ(inout vec3 p, inout vec3 n, vec3 o, float a) {
    float c = cos(a), s = sin(a); vec3 r = p - o;
    p = o + vec3(r.x * c - r.y * s, r.x * s + r.y * c, r.z);
    n = vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
  }
  void main() {
    vec3 p = position, n = normal;
    vOcc = aOcc;
    if (uKind == 1 && aMat > 1.5) {
      vec3 r = p - vec3(0., uHingeY, uHingeZ);
      float c = cos(uDoorA), s = sin(uDoorA);
      r = vec3(r.x, r.y * c - r.z * s, r.y * s + r.z * c);
      n = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
      p = vec3(0., uHingeY, uHingeZ) + r;
    } else if (uKind == 3) {
      // Skinned: each vertex follows up to four bones of the run cycle,
      // blended by its baked weights, so joints bend without creasing.
      mat4 B = uBones[int(aBone.x + .5)] * aBoneW.x + uBones[int(aBone.y + .5)] * aBoneW.y
             + uBones[int(aBone.z + .5)] * aBoneW.z + uBones[int(aBone.w + .5)] * aBoneW.w;
      // The jaw works with the breath, in the head's own frame (before skinning).
      if (aJaw > .001) rotX(p, n, vec3(.0075, .3567, .0298), (.06 + .06 * sin(uPhase * .5)) * uRun * aJaw);
      // The cloak streams back behind the runner.
      if (abs(aMat - 10.) < .5) {
        float hang = smoothstep(.33, .1, p.y);
        p.z -= uRun * hang * hang * (.03 + .006 * sin(uPhase * 2. + p.y * 40.));
      }
      p = (B * vec4(p, 1.)).xyz;
      n = mat3(B) * n;
    } else if (uKind == 2) {
      float s = p.y;
      p = mix(uLadTop, uLadBot, min(s, uUnroll)) + vec3(p.x, 0., p.z);
    }
  #ifdef USE_INSTANCING
    p = (instanceMatrix * vec4(p, 1.)).xyz;
    n = mat3(instanceMatrix) * n;
  #endif
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    vN = normalize(normalMatrix * n);
    vV = mv.xyz;
    vLocal = p * uLocalScale;
    vObj = p;
    vMat = aMat;
    gl_Position = projectionMatrix * mv;
  }
`;

const metalFrag = /* glsl */ `
  uniform float uTime, uHover, uRadiusPx, uFade, uPlank, uDiffuse, uOcc, uMask, uRedMat, uWarm;
  uniform vec2 uPointer;            // render px, origin bottom left
  uniform float uTint[12];
  uniform mat3 normalMatrix;
  varying vec3 vN, vV, vLocal, vObj;
  varying float vMat, vOcc;

  float lmHeight(vec3 q, float t, float s) {
    vec3 w = q;
    w += .75 * sin(w.zxy * .93 + vec3(1.7, 9.2, 4.1) + t * vec3(.71, .53, .89));
    w += .30 * sin(w.yzx * 1.71 + vec3(6.3, 2.8, 7.5) - t * vec3(.47, .83, .61));
    w += .14 * sin(w.zxy * 2.87 + vec3(3.9, 5.1, .6) + t * vec3(.37, .29, .53));
    float g = sin(w.x) * cos(w.y) + sin(w.y) * cos(w.z) + sin(w.z) * cos(w.x);
    float r = sin(1.3 * w.x + .6 * w.z) * cos(1.2 * w.y - .4 * w.x);
    float k = mix(.6, .08, s);
    float swell = sin(.55 * q.x + .31 * t) * sin(.62 * q.y - 1.3) * sin(.5 * q.z + .7 + .23 * t);
    return g * .4 + swell * .45 - s * sqrt(r * r + k * k) * .5;
  }
  float band(float x, float at, float w) {
    float d = (x - at) / (w * mix(1.35, .7, .25));
    return exp(-d * d * d * d * .6 - d * d * .4);
  }
  float studio(vec3 R) {
    float y = R.y, az = atan(R.x, R.z);
    float around = .68 + .32 * cos(az + .3);
    float m = .07 + .35 * smoothstep(0., 1., y) - .04 * smoothstep(-.1, -.9, y);
    m += around * (1.3 * band(y, .86, .16) + .85 * band(y, .44, .07) + 1.5 * band(y, .17, .05) + .95 * band(y, -.3, .06) + .35 * band(y, -.62, .12));
    m += (1.6 * band(az, -.8, .14) + 1.1 * band(az, 1.15, .1)) * smoothstep(-.4, 0., y) * smoothstep(.95, .6, y);
    m += .7 * band(abs(az), 2.8, .25) * band(y, .1, .2);
    float card = (.25 + .95 * smoothstep(-.35, .55, y)) * band(y, .12, .42);
    m += card * (band(az, -.36, .2) + .8 * band(az, .46, .17));
    return m * (1. - .85 * band(y, -.03, .04));
  }
  vec3 softEnv(vec3 d) {
    float y = d.y;
    float n = smoothstep(.25, .75, y) * 1.4, r = .2 + .06 * (1. - abs(y)), i = smoothstep(0., -.4, y) * .05;
    vec3 c = vec3(r + n + i, r + n + i, 1.02 * r + n + i);
    c += .45 * smoothstep(cos(.9), cos(.35), dot(d, normalize(vec3(-1., .25, .3))));
    c += .35 * smoothstep(cos(.9), cos(.35), dot(d, normalize(vec3(1., .25, -.3))));
    return c;
  }
  vec2 envBRDF(float NoV, float rough) {
    vec4 c0 = vec4(-1., -.0275, -.572, .022), c1 = vec4(1., .0425, 1.04, -.04);
    vec4 r = rough * c0 + c1;
    float a = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
    return vec2(-1.04, 1.04) * a + r.zw;
  }
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }

  void main() {
    float t = uTime * .55;
    vec3 V = normalize(-vV);
    vec3 N = normalize(vN);
    vec3 face = cross(dFdx(vV), dFdy(vV));
    if (dot(N, face) * dot(V, face) < 0.) N = -N;

    // Bump from the flowing height field.
    float freq = 2.6 / 1.9;
    vec3 q = vLocal * freq;
    float e = .015, h0 = lmHeight(q, t, .25);
    vec3 grad = vec3(lmHeight(q + vec3(e, 0, 0), t, .25) - h0, lmHeight(q + vec3(0, e, 0), t, .25) - h0, lmHeight(q + vec3(0, 0, e), t, .25) - h0) * (freq / e);
    vec3 gv = normalMatrix * grad;
    gv -= N * dot(gv, N);
    float form = mix(.3, 1., 1. - smoothstep(.02, .12, length(fwidth(N))));
    float fine = 1. - smoothstep(.1, .4, length(fwidth(q)));
    N = normalize(N - gv * .8 * .9 * .06 * form * fine * mix(.55, 1., smoothstep(0., .4, dot(N, V))));

    // Rings round the cursor.
    if (uHover > .001) {
      vec2 ptr = (uPointer - gl_FragCoord.xy) / uRadiusPx;
      float r = length(ptr) + 1e-4;
      vec2 away = -ptr / r;
      float ring = cos(17. * r - 9. * t) * exp(-2.6 * r) * (1. - exp(-26. * r)) + .45 * cos(29. * r - 13. * t + 1.3) * exp(-4.5 * r) * (1. - exp(-40. * r));
      float dent = 2.2 * r * exp(-7. * r * r);
      N = normalize(N + vec3(away * (.55 * ring + .8 * dent) * .8 * uHover, 0.));
    }

    vec3 tint = pow(vec3(.86, .87, .90), vec3(2.2));
    float rough = .025;
    if (dot(N, V) < .04) N = normalize(N + V * (.04 - dot(N, V)));
    vec3 R = reflect(-V, N);
    float NoV = clamp(dot(N, V), 0., 1.);
    vec3 F0 = tint * 1.25;
    vec3 hue = mix(vec3(1.02, 1., .97), vec3(.94, .98, 1.06), smoothstep(-.3, .6, R.y));
    float st = studio(R);
    vec3 envScale = mix(vec3(1.), st * hue, .8);
    vec3 emitted = tint * hue * max(st - .6, 0.) * .3 * .8 * 1.25;
    vec2 brdf = envBRDF(NoV, rough);
    vec3 col = softEnv(R) * (F0 * brdf.x + brdf.y) * envScale + emitted;
    // Big smooth surfaces (the horse's flank) mostly mirror the dark part of
    // the studio; a matte, marble-like key light keeps their form readable.
    vec3 Lk = normalize(vec3(-.55, .6, .58));
    float lam = max(dot(N, Lk), 0.);
    vec3 matte = vec3(.95, .93, .9) * (.03 + 1.15 * pow(lam, 1.4) + .4 * pow(1. - NoV, 3.) + .1 * max(N.y, 0.));
    col = col * (1. - .55 * uDiffuse) + matte * uDiffuse;

    // Material tone, and planks on the horse.
    float tone = uTint[int(vMat + .5)];
    if (uPlank > .5 && vMat < 2.5) {   // wood only, not the rope
      float yy = (vObj.y + .3 * sin(vObj.x * .6)) / .17;
      float row = floor(yy);
      float xx = (vObj.x + fract(sin(row * 12.9898) * 43758.5) * 2.) / .9;
      if (fract(yy) < .08 || fract(xx) < .025) tone *= .45;
      tone *= .85 + .3 * fract(sin((row * 31. + floor(xx)) * 78.233) * 43758.5);
    }
    // Tone and fade act on the final value, so they set the dot density directly.
    // Creases, sockets and folds go dark, so the form reads in dots.
    tone *= 1. - uOcc * smoothstep(.05, .7, vOcc);
    col = pow(aces(col), vec3(1. / 2.2)) * tone * (1. - uFade);
    // Material 11: the helmet's openings, one flat shadow whatever the angle.
    if (abs(vMat - 11.) < .5) col = vec3(uTint[11] * (1. - uFade));
    // Brightness in red; green flags 'soldier' (dotted red whatever the scene's ink).
    gl_FragColor = vec4(dot(col, vec3(.2126, .7152, .0722)), max(uMask, 1. - step(.5, abs(vMat - uRedMat))), uWarm, 1.);
  }
`;

const passVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }
`;

// Cream dots where the Bayer threshold says so, else transparent; red for the
// soldiers, and a warm ramp for the bust.
const ditherFrag = /* glsl */ `
  uniform sampler2D tScene;
  uniform vec2 uRes;
  uniform float uCell, uDim;
  uniform vec3 uInk, uRedInk;
  varying vec2 vUv;
  void main() {
    vec2 cell = floor(gl_FragCoord.xy / uCell);
    vec2 c = (cell + .5) * uCell / uRes, o = .25 * uCell / uRes;
    vec4 s = (texture2D(tScene, c + vec2(-o.x, -o.y)) + texture2D(tScene, c + vec2(o.x, -o.y)) + texture2D(tScene, c + vec2(-o.x, o.y)) + texture2D(tScene, c + o)) * .25;
    if (s.a < .004) { gl_FragColor = vec4(0.); return; }
    float lum = s.r / s.a, mask = s.g / s.a;
    ivec2 b = ivec2(cell);
    int v = 0;
    for (int i = 0; i < 3; i++) {
      int bx = (b.x >> i) & 1, by = (b.y >> i) & 1;
      v |= ((2 * (bx ^ by) + by) << (2 * (2 - i)));
    }
    float th = (float(v) + .5) / 64.;
    float bit = floor(lum * (1. - uDim) + th);
    // Warm-shaded objects (the bust): cream in the light; where the shadow
    // falls the dots turn blood red, then darken to black in the deepest part.
    float warm = s.b / s.a;
    vec3 blood = vec3(.66, .02, .05);
    vec3 shade = mix(mix(vec3(.08, 0., .01), blood, smoothstep(.05, .32, lum)), uInk, smoothstep(.42, .68, lum));
    vec3 ink = mix(uInk, shade, warm);
    // Red cloth on a warm object (the bust's cloak) is shaded too, so its folds
    // read: near black in the creases, blood red, then the soldiers' red in the light.
    vec3 cloth = mix(mix(vec3(.12, 0., .01), blood, smoothstep(.04, .3, lum)), uRedInk, smoothstep(.36, .7, lum));
    vec3 red = mix(uRedInk, cloth, warm);
    gl_FragColor = vec4(mix(ink, red, step(.5, mask)) * bit, bit) * s.a;
  }
`;

// ---------- Run cycle ----------
// One stride of a sprinting hoplite, as smooth functions of the phase (one
// cycle = 2π): every angle is a sum of sines, so the motion never snaps.
// Bone matrices are built down the hierarchy: each turns about its joint
// (rest-pose position) on top of its parent's transform.
const _m = new THREE.Matrix4(),
  _r = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _e = new THREE.Euler(0, 0, 0, "YXZ");
const _local = Array.from({ length: 11 }, () => new THREE.Matrix4()),
  _lean = new THREE.Matrix4();
function about(out, j, x, y, z) {
  _e.set(x, y, z, "YXZ");
  _q.setFromEuler(_e);
  _r.makeRotationFromQuaternion(_q);
  out.makeTranslation(j[0], j[1], j[2]).multiply(_r);
  return out.multiply(_m.makeTranslation(-j[0], -j[1], -j[2]));
}
// A Trojan at the gate waving the army in: standing still, his sword arm up
// and swinging slowly from side to side over his head.
function poseWave(bones, t) {
  pose(bones, 0, 0);
  const J = RIG.joint;
  about(_local[8], J[8], 0.2 * Math.sin(t * 3.2), 0, WAVE.up + WAVE.side * Math.sin(t * 3.2));
  for (let b = 0; b < 11; b++) {
    const p = RIG.parent[b];
    if (p < 0) bones[b].copy(_local[b]);
    else bones[b].multiplyMatrices(bones[p], _local[b]);
  }
}
const WAVE = { up: -0.45, side: 0.5 };
function pose(bones, ph, run) {
  const S = Math.sin,
    C = Math.cos,
    k = run,
    J = RIG.joint;
  // One leg, f its own phase (the other runs half a cycle behind):
  //   thigh  swings, + forward, a touch more forward than back;
  //   knee   folds most as the leg comes through, almost straight as it plants;
  //   foot   toes up as it reaches for the ground, toes down as it pushes off;
  //   splay  the knee tracks a little in as the leg swings through.
  const leg = (f, side) => ({
    thigh: 0.56 * S(f) + 0.08,
    knee: 0.16 + 1.2 * (0.5 + 0.5 * C(f - 0.35)) ** 2,
    foot: 0.32 * S(0.3 - f) + 0.05,
    splay: 0.05 * side * (0.5 + 0.5 * C(f - 0.35)),
  });
  const L = leg(ph, -1),
    R = leg(ph + Math.PI, 1);
  // Root: the pelvis turns and rolls with the stride and dips a breath on each
  // landing (twice a cycle); the whole runner leans in from the feet.
  about(_local[0], J[0], 0.02 * C(2 * ph) * k, 0.11 * S(ph) * k, 0.035 * S(ph) * k);
  _local[0].premultiply(_m.makeTranslation(0, -0.0022 * (0.5 + 0.5 * C(2 * ph)) * k, 0));
  _local[0].premultiply(about(_lean, [0, 0, 0], 0.17 * k, 0, 0));
  about(_local[1], J[1], -L.thigh * k, 0, L.splay * k);
  about(_local[2], J[2], L.knee * k, 0, 0);
  about(_local[9], J[9], L.foot * k, 0, 0);
  about(_local[3], J[3], -R.thigh * k, 0, R.splay * k);
  about(_local[4], J[4], R.knee * k, 0, 0);
  about(_local[10], J[10], R.foot * k, 0, 0);
  // Spine and chest take back the pelvis turn and then some: shoulders against hips.
  about(_local[5], J[5], 0.03 * k, -0.12 * S(ph) * k, -0.02 * S(ph) * k);
  about(_local[6], J[6], (0.04 + 0.015 * C(2 * ph)) * k, -0.12 * S(ph) * k, -0.02 * S(ph) * k);
  // Head: holds steady against the trunk's turn and lean, eyes on the target,
  // with a small nod as each foot lands and a slight tilt into the stride.
  about(_local[7], J[7], (-0.13 - 0.035 * C(2 * ph)) * k, 0.12 * S(ph) * k, 0.03 * S(ph + 0.4) * k);
  // Sword arm pumps against the leg on its side, a little across the body.
  about(_local[8], J[8], 0.32 * S(ph + 0.2) * k, 0, 0.06 * S(ph) * k);
  for (let b = 0; b < 11; b++) {
    const p = RIG.parent[b];
    if (p < 0) bones[b].copy(_local[b]);
    else bones[b].multiplyMatrices(bones[p], _local[b]);
  }
}

// Shared noise for the simulation and the storm.
const noise = /* glsl */ `
  vec2 hash2(vec2 p, float seed) {
    p = vec2(dot(p, vec2(127.1, 311.7)) + seed, dot(p, vec2(269.5, 183.3)) - seed);
    return -1. + 2. * fract(sin(p) * 43758.5453);
  }
  float gnoise(vec2 p, float seed) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f);
    return mix(mix(dot(hash2(i, seed), f), dot(hash2(i + vec2(1, 0), seed), f - vec2(1, 0)), u.x),
               mix(dot(hash2(i + vec2(0, 1), seed), f - vec2(0, 1)), dot(hash2(i + vec2(1, 1), seed), f - vec2(1, 1)), u.x), u.y);
  }
`;

// Burst: a critically damped spring per field cell, kicked by the pointer's
// path, drifting with the wind and swirled by noise.
const burstFrag = /* glsl */ `
  uniform sampler2D tPrev;
  uniform vec2 uA, uB;
  uniform float uDt, uHover, uAspect;
  varying vec2 vUv;
  ${noise}
  void main() {
    vec4 st = texture2D(tPrev, vUv);
    vec2 x = st.xy * .3, v = st.zw;
    vec2 asp = vec2(uAspect, 1.), q = vUv * asp, a = uA * asp, b = uB * asp;
    float r = ${RADIUS.toFixed(3)};
    vec2 ab = b - a;
    float len = length(ab);
    float h = len > 1e-6 ? clamp(dot(q - a, ab) / (len * len), 0., 1.) : 0.;
    vec2 off = q - (a + ab * h);
    float d = length(off);
    float f = d < r ? pow(1. - (d / r) * (d / r), 2.) : 0.;
    vec2 away = off / max(d, .08 * r);
    vec2 along = len > 1e-6 ? ab / len : vec2(0.);
    float speed = min(len / uDt, 1.);
    vec2 k = (.55 * away + along) * speed * min(len / r, 1.) * f * uHover;
    float w = 5. / ${RECOVER.toFixed(2)};
    k *= .55 * 2.2 * w * r;
    k += vec2(cos(.2618), sin(.2618)) * length(k) * .6 * .35;
    float db = length(q - b);
    float fb = db < r ? pow(1. - (db / r) * (db / r), 2.) : 0.;
    vec2 hold = (q - b) / max(db, 1e-4) * .06 * r * .55 * fb * uHover;
    float ang = clamp(gnoise(q / .12, 5.) * 2.2, -1., 1.) * .55 * 7. * uDt;
    vec2 y = x - hold;
    float e = exp(-w * uDt);
    v += k;
    vec2 c = v + w * y;
    y = (y + c * uDt) * e;
    v = (v - w * c * uDt) * e;
    v = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * v;
    x = y + hold;
    float mx = min(.75 * r, .3), lx = length(x);
    if (lx > mx) { vec2 dir = x / lx; x = dir * mx; v -= dir * max(dot(v, dir), 0.); }
    gl_FragColor = vec4(x / .3, v);
  }
`;

const lagFrag = /* glsl */ `
  uniform sampler2D tBurst, tPrev;
  uniform float uDt;
  varying vec2 vUv;
  void main() {
    vec2 bx = texture2D(tBurst, vUv).xy;
    vec2 lz = texture2D(tPrev, vUv).zw;
    gl_FragColor = vec4(bx, mix(lz, bx, 1. - exp(-uDt / .16)));
  }
`;

// Display: draw every dot as a small square particle at its rest place plus
// its burst offset (four kinds, each turning and lagging a little
// differently). Where nothing moved, the dithered image shows as it is.
const displayFrag = /* glsl */ `
  uniform sampler2D tDither, tField;
  uniform vec2 uRes;
  uniform float uAspect, uCell, uStorm, uTime, uDrop, uAmp;
  uniform vec2 uBias;
  uniform vec3 uGlow;
  varying vec2 vUv;
  ${noise}
  const float R = ${RADIUS.toFixed(3)};

  uint lowbias(uvec2 c) {
    uint h = c.x * 0x8da6b343u ^ c.y * 0xd8163841u;
    h ^= h >> 16; h *= 0x7feb352du; h ^= h >> 15;
    return h;
  }
  vec2 storm(vec2 r) {
    if (uStorm < .001) return vec2(0.);
    vec2 n = vec2(gnoise(r * 2.2 + uTime * .15, 1.), gnoise(r * 2.2 - uTime * .12, 9.));
    return (n * 1.4 * uAmp + uBias) * uStorm;
  }
  // Field at a rest place, in canvas-height units; kind picks how much lag.
  vec2 field(vec2 r, float lagMix) {
    vec4 f = texture2D(tField, r / vec2(uAspect, 1.));
    return mix(f.xy, f.zw, lagMix) * .3 + storm(r);
  }
  vec4 img(vec2 r) { return texture2D(tDither, r / vec2(uAspect, 1.)); }

  void main() {
    float px = 1. / uRes.y;
    vec2 p = vUv * vec2(uAspect, 1.);
    vec2 F0 = field(p, 1.);
    if (length(F0) < .02 * px) { gl_FragColor = img(p); return; }

    // Invert the mean field: where did the dot now here start from?
    vec2 r0 = p - F0;
    r0 = p - field(r0, 1.);
    r0 = p - field(r0, 1.);

    float AMT[4] = float[4](.84, 1.14, .94, 1.24);
    float TRN[4] = float[4](.26, -.18, -.34, .10);
    float LAG[4] = float[4](0., .5, .2, .1);
    vec4 acc = vec4(0.);
    float cell = uCell;
    for (int k = 0; k < 4; k++) {
      float cs = cos(TRN[k]), sn = sin(TRN[k]);
      mat2 M = mat2(cs, sn, -sn, cs) * AMT[k];
      vec2 rk = p - M * field(r0, LAG[k]);
      // The finale's melt moves dots far: solve for this kind's own start.
      if (uDrop < .9) for (int it = 0; it < 4; it++) rk = p - M * field(rk, LAG[k]);
      vec2 base = floor(rk / cell - .5);
      for (int j = 0; j < 4; j++) {
        vec2 c = base + vec2(float(j & 1), float(j >> 1));
        uint h = lowbias(uvec2(ivec2(c) + 4096));
        if (int(h % 4u) != k) continue;
        float hj = float((h >> 8) & 255u) / 255.;
        if (uStorm > .001 && float((h >> 16) & 255u) / 255. < uStorm * uDrop) continue;
        vec2 rest = (c + .5) * cell;
        vec4 col = img(rest);
        if (col.a < .01) continue;
        vec2 fr = field(rest, LAG[k]);
        vec2 m = M * fr;
        float shown = smoothstep(.5 * cell, 4. * cell, length(fr));
        float far = smoothstep(0., .75 * R, length(m));
        float spread = smoothstep(0., 2. * cell, length(m));
        float half_ = .5 * cell * (1. - .28 * shown * hj) * (1. + .3 * spread) * (1. - .5 * .35 * far);
        vec2 ctr = rest + m;
        vec2 lo = max(p - .5 * px, ctr - half_), hi = min(p + .5 * px, ctr + half_);
        float cov = max(hi.x - lo.x, 0.) * max(hi.y - lo.y, 0.) / (px * px);
        if (cov <= 0.) continue;
        col.rgb *= 1. + .22 * shown * (hj - .5);
        col.rgb += uGlow * .12 * smoothstep(0., .03, length(m)) * col.a;
        col *= (1. - .35 * far * .85) * min(cov, 1.);
        acc += col * (1. - acc.a);
      }
    }
    // The image itself, where its own dot has not left.
    vec2 own = (floor(p / cell) + .5) * cell;
    float stay = 1. - smoothstep(.5 * cell, 4. * cell, length(field(own, 1.)));
    acc += img(p) * stay * (1. - acc.a);
    gl_FragColor = acc;
  }
`;

// Flow: from one held picture to another, every dither dot travels on its
// own curved path to a dot of the other, in a wave across the screen.
const flowVert = /* glsl */ `
  attribute vec2 aFrom, aTo;
  attribute vec4 aColA, aColB;
  attribute float aSeed, aDelay;
  uniform float uP, uSize, uTime;
  varying vec4 vCol;
  void main() {
    float t = clamp((uP - aDelay) / .65, 0., 1.);
    t = t * t * (3. - 2. * t);
    vec2 d = aTo - aFrom;
    vec2 side = vec2(-d.y, d.x);
    float arc = sin(3.14159 * t);
    // A curved path, bending one way or the other, with a little drift.
    vec2 pos = mix(aFrom, aTo, t) + side * (aSeed - .5) * .28 * arc
             + vec2(sin(aSeed * 40. + uTime * 1.3), cos(aSeed * 31. + uTime * 1.1)) * .012 * arc;
    vCol = mix(aColA, aColB, smoothstep(.25, .75, t));
    vCol *= 1. - .1 * arc;
    gl_Position = vec4(pos, 0., 1.);
    gl_PointSize = uSize * (1. + .15 * arc);
  }
`;
const flowFrag = /* glsl */ `
  varying vec4 vCol;
  void main() { gl_FragColor = vCol; }
`;

// Hilbert index of a cell (n a power of two): neighbours on screen stay
// neighbours in the order, so pairing two pictures by it keeps the flow local.
function hilbert(n, x, y) {
  let d = 0;
  for (let s = n >> 1; s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0,
      ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        x = s - 1 - x;
        y = s - 1 - y;
      }
      const t = x;
      x = y;
      y = t;
    }
  }
  return d;
}

// ---------- The renderer ----------

export function initCloud(stage) {
  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    depth: false,
    stencil: false,
  });
  const coarse = matchMedia("(pointer: coarse)").matches;
  const dpr = Math.min(devicePixelRatio || 1, 2, coarse ? 1.5 : 2);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;
  stage.appendChild(renderer.domElement);
  renderer.domElement.style.touchAction = "pan-y";

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.03, 160);
  scene.add(camera);

  // ---- Materials ----
  const shared = {
    uTime: { value: 0 },
    uHover: { value: 0 },
    uPointer: { value: new THREE.Vector2(-1e4, -1e4) },
    uRadiusPx: { value: 200 },
  };
  const tints = (o) => {
    const a = new Array(12).fill(1);
    for (const k in o) a[k] = o[k];
    return a;
  };
  const metal = (extra = {}) =>
    new THREE.ShaderMaterial({
      vertexShader: metalVert,
      fragmentShader: metalFrag,
      side: THREE.DoubleSide,
      uniforms: {
        ...shared,
        uKind: { value: 0 },
        uDoorA: { value: 0 },
        uHingeY: { value: HORSE.hingeY },
        uHingeZ: { value: HORSE.hingeZ },
        uUnroll: { value: 0 },
        uRun: { value: 0 },
        uPhase: { value: 0 },
        uBones: { value: Array.from({ length: 11 }, () => new THREE.Matrix4()) },
        uLadTop: { value: new THREE.Vector3() },
        uLadBot: { value: new THREE.Vector3() },
        uLocalScale: { value: 1 },
        uFade: { value: 0 },
        uPlank: { value: 0 },
        uDiffuse: { value: 0.6 },
        uOcc: { value: 0.85 },
        uMask: { value: 0 },
        uRedMat: { value: -1 },
        uWarm: { value: 0 },
        uTint: { value: tints({}) },
        ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { value: v }])),
      },
    });
  // Soldier tones by material: skin, helmet, crest, steel, shield, rim, lambda, mouth, teeth, leather, cloak.
  const SOLDIER_T = tints({
    0: 0.68,
    1: 1.15,
    2: 0.62,
    3: 1.3,
    4: 0.8,
    5: 1.15,
    6: 1.35,
    7: 0.03,
    8: 1.4,
    9: 0.5,
    10: 0.55,
  });
  // The bust and the horse are shaded warm (see the dither pass): cream lights, shadows from blood red to black.
  const bustMat = metal({
    uLocalScale: 2.2,
    uDiffuse: 0.45,
    uOcc: 0.7,
    uWarm: 1,
    uRedMat: 10,
    uTint: tints({ 1: 2.4, 3: 0.62, 4: 0.6, 5: 2.4, 6: 0.3, 7: 0.04, 9: 0.28, 10: 0.85, 11: 0.07 }),
  }); // (11: the face's openings, flat shadow) helmet bronze-bright, leather dark, cloak and crest (10) in soldier red
  const horseMat = metal({
    uKind: 1,
    uLocalScale: 0.45,
    uPlank: 1,
    uOcc: 0.7,
    uWarm: 1,
    uTint: tints({ [HM.WOOD]: 1.3, [HM.REBATE]: 0.1, [HM.DOOR]: 1.35, [HM.ROPE]: 1.5 }),
  }); // as bright as the bust
  const soldierMat = metal({ uKind: 3, uLocalScale: 4, uTint: SOLDIER_T, uMask: 1, uOcc: 0.9 });
  const heroMat = metal({
    uKind: 3,
    uLocalScale: 4,
    uTint: tints({
      0: 0.66,
      1: 1.1,
      2: 0.6,
      3: 1.2,
      4: 0.7,
      5: 1.1,
      6: 1.3,
      7: 0.02,
      8: 1.4,
      9: 0.45,
      10: 0.5,
    }),
    uMask: 1,
    uOcc: 1,
  });
  const propMat = metal({ uLocalScale: 0.8, uTint: tints({ 0: 0.22 }) });
  const cavMat = metal({ uLocalScale: 0.8, uTint: tints({ 0: 0.18 }) });
  cavMat.side = THREE.BackSide;
  const ladderMat = metal({ uKind: 2, uLocalScale: 2, uTint: tints({ 0: 1.1 }) });
  // Proof and the treasury: the canary chest (dark wood, bright bands) and the coins.
  const chestMat = metal({ uLocalScale: 1.4, uDiffuse: 0.9, uOcc: 0, uTint: tints({ 0: 0.42 }) });
  const bandMat = metal({ uLocalScale: 2, uTint: tints({ 0: 0.9 }) });
  // Troy's gate, close up: stone, and wooden leaves with planks.
  const stoneMat = metal({
    uLocalScale: 0.35,
    uDiffuse: 1,
    uOcc: 0,
    uWarm: 1,
    uTint: tints({ 0: 0.3 }),
  }); // dark, so the horse stands out
  const leafMat = metal({
    uLocalScale: 0.5,
    uDiffuse: 0.8,
    uPlank: 1,
    uOcc: 0,
    uWarm: 1,
    uTint: tints({ 0: 0.38 }),
  });
  // The finale: Troy's walls and the moon.
  const cityMat = metal({
    uLocalScale: 0.25,
    uDiffuse: 0.95,
    uOcc: 0,
    uWarm: 1,
    uTint: tints({ 0: 0.2 }),
  });
  const moonMat = metal({
    uLocalScale: 0.4,
    uDiffuse: 1,
    uOcc: 0,
    uWarm: 1,
    uTint: tints({ 0: 1.05 }),
  });
  // Light from inside the city, through the open gate: the doorway glows and spills onto the ground.
  const glowMat = metal({
    uLocalScale: 0.6,
    uDiffuse: 0,
    uOcc: 0,
    uWarm: 1,
    uMask: 1,
    uTint: tints({ 0: 1.6 }),
  });
  const spillMat = metal({
    uLocalScale: 0.6,
    uDiffuse: 0,
    uOcc: 0,
    uWarm: 1,
    uTint: tints({ 0: 0.32 }),
  });
  // The Trojan who opens the gate: dark against the light behind him.
  const guardMat = metal({
    uKind: 3,
    uLocalScale: 4,
    uTint: tints({
      0: 0.14,
      1: 0.2,
      2: 0.14,
      3: 0.2,
      4: 0.14,
      5: 0.2,
      6: 0.2,
      7: 0.02,
      8: 0.25,
      9: 0.12,
      10: 0.14,
    }),
    uMask: 0,
    uOcc: 0.9,
  });
  const goldMat = metal({
    uLocalScale: 3,
    uDiffuse: 0.8,
    uOcc: 0,
    uMask: 1,
    uTint: tints({ 0: 0.85 }),
  }); // in the soldiers' bright red

  // ---- Fullscreen passes and targets ----
  const fsGeo = new THREE.BufferGeometry();
  fsGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const fsScene = new THREE.Scene();
  const fsMesh = new THREE.Mesh(fsGeo);
  fsMesh.frustumCulled = false;
  fsScene.add(fsMesh);
  const pass = (fragmentShader, uniforms) =>
    new THREE.ShaderMaterial({
      vertexShader: passVert,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
  const ditherMat = pass(ditherFrag, {
    tScene: { value: null },
    uRes: { value: new THREE.Vector2() },
    uCell: { value: 2 },
    uDim: { value: 0 },
    uInk: { value: INK.clone() },
    uRedInk: { value: RED.clone() },
  });
  const burstMat = pass(burstFrag, {
    tPrev: { value: null },
    uA: { value: new THREE.Vector2() },
    uB: { value: new THREE.Vector2() },
    uDt: { value: 1 / 60 },
    uHover: { value: 0 },
    uAspect: { value: 1 },
  });
  const lagMat = pass(lagFrag, {
    tBurst: { value: null },
    tPrev: { value: null },
    uDt: { value: 1 / 60 },
  });
  const displayMat = pass(displayFrag, {
    tDither: { value: null },
    tField: { value: null },
    uRes: { value: new THREE.Vector2() },
    uAspect: { value: 1 },
    uCell: { value: PARTICLE },
    uStorm: { value: 0 },
    uDrop: { value: 0.92 },
    uAmp: { value: 0.5 },
    uBias: { value: new THREE.Vector2(0.125, 0.25) },
    uTime: { value: 0 },
    uGlow: { value: GLOW.clone() },
  });
  const runPass = (mat, target) => {
    fsMesh.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(fsScene, fsCam);
  };

  const sceneRT = new THREE.WebGLRenderTarget(1, 1, {
    samples: 4,
    depthBuffer: true,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const ditherRT = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });
  const rtF = (filter) =>
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: filter,
      magFilter: filter,
      depthBuffer: false,
    });
  const burst = [rtF(THREE.NearestFilter), rtF(THREE.NearestFilter)];
  // The lag field is read bilinearly by the display (a smooth field inverts well).
  const lag = [rtF(THREE.LinearFilter), rtF(THREE.LinearFilter)];

  // ---- Flow between two held pictures (gate to finale) ----
  const flowMat = new THREE.ShaderMaterial({
    vertexShader: flowVert,
    fragmentShader: flowFrag,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uP: { value: 0 }, uSize: { value: 2 }, uTime: { value: 0 } },
  });
  const flowScene = new THREE.Scene();
  let flowPts = null,
    flowP = -1;
  const shots = [null, null];
  let readBuf = null;
  // The dots of the picture now in the dither target: place (clip space), colour.
  const grab = () => {
    const W = ditherRT.width,
      H = ditherRT.height,
      cell = DOT_CSS * (W / cloud.width);
    if (!readBuf || readBuf.length !== W * H * 4) readBuf = new Uint8Array(W * H * 4);
    renderer.readRenderTargetPixels(ditherRT, 0, 0, W, H, readBuf);
    const cw = Math.floor(W / cell),
      ch = Math.floor(H / cell),
      n = 1 << Math.ceil(Math.log2(Math.max(cw, ch, 2)));
    const pos = [],
      col = [],
      key = [];
    for (let cy = 0; cy < ch; cy++)
      for (let cx = 0; cx < cw; cx++) {
        const px = Math.floor((cx + 0.5) * cell),
          py = Math.floor((cy + 0.5) * cell),
          i = (py * W + px) * 4;
        if (readBuf[i + 3] < 8) continue;
        pos.push((((cx + 0.5) * cell) / W) * 2 - 1, (((cy + 0.5) * cell) / H) * 2 - 1);
        col.push(
          readBuf[i] / 255,
          readBuf[i + 1] / 255,
          readBuf[i + 2] / 255,
          readBuf[i + 3] / 255,
        );
        key.push(hilbert(n, cx, cy));
      }
    // Sort by Hilbert index, packed with the dot's number into one float (a fast native sort).
    const packed = new Float64Array(key.length);
    for (let i = 0; i < key.length; i++) packed[i] = key[i] * 1048576 + i;
    packed.sort();
    const order = new Int32Array(key.length);
    for (let i = 0; i < key.length; i++) order[i] = packed[i] % 1048576;
    return { pos, col, order, cell };
  };

  // ---- Pointer (the disintegrate uses the raw path) ----
  const ptr = { on: false, x: 0.5, y: 0.5, px: null, py: null, sx: -1e4, sy: -1e4, hover: 0 };
  const setPtr = (e) => {
    if (e.pointerType === "touch" && e.type !== "pointerdown" && !(e.buttons & 1)) return;
    ptr.x = e.clientX / innerWidth;
    ptr.y = 1 - e.clientY / innerHeight;
    ptr.on = true;
    cloud.onPointer?.();
  };
  addEventListener("pointermove", setPtr, { passive: true });
  addEventListener("pointerdown", setPtr, { passive: true });
  const off = () => {
    ptr.on = false;
    ptr.px = ptr.py = null;
  };
  addEventListener(
    "pointerup",
    (e) => {
      if (e.pointerType === "touch") off();
    },
    { passive: true },
  );
  addEventListener("pointercancel", off, { passive: true });
  addEventListener("blur", off);
  addEventListener(
    "pointerout",
    (e) => {
      if (!e.relatedTarget) off();
    },
    { passive: true },
  );

  const cloud = {
    ready: null,
    onPlace: null,
    onResize: null,
    onPointer: null,
    focus: -1,
    width: 1,
    height: 1,
    bustTopPct: 29,
    headPx: null,
    storm: 0,
    camera,
  };

  // ---- Scene objects ----
  let bust = null,
    bustWidth = 0.74,
    ladder = null,
    chest = null,
    lid = null,
    mound = null,
    coins = null,
    troy = null,
    gateway = null,
    leaves = [],
    wheels = [];
  const soldiers = [];
  const behind = [],
    lightIn = [];
  let guard = null; // the Trojan who waves the army in   // the horse and its props, hidden while the army stands before the gate
  let soldierFade = 0; // see the soldiers' onBeforeRender
  const world = new THREE.Group();
  scene.add(world);

  const load = (u) =>
    fetch(u).then((r) => {
      if (!r.ok) throw new Error(u);
      return r.arrayBuffer();
    });
  cloud.ready = Promise.all(
    ["bust", "horse", "soldier", "hero"].map((n) =>
      load(`/assets/${n}.bin`).then(unpackMesh).then(parseMesh),
    ),
  ).then(([g, horseGeo, soldierGeo, heroGeo]) => {
    // The bust: stand it on y = 0, height 1, centred.
    g.computeBoundingBox();
    // (Read the box first: translate and scale recompute it in place.)
    const bb = g.boundingBox.clone(),
      h = bb.max.y - bb.min.y;
    bustWidth = (bb.max.x - bb.min.x) / h;
    g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    g.scale(1 / h, 1 / h, 1 / h);
    bust = new THREE.Mesh(g, bustMat);
    bust.frustumCulled = false;
    bust.matrixAutoUpdate = false;
    camera.add(bust);
    // The Spartan face (see carve.js): the scan's openings reshaped, with a
    // shadow lining behind them. The scan itself is left as loaded.
    const { index: spartaIndex, lining, ...sparta } = carveFace(g);
    for (const k in sparta) g.setAttribute(k, sparta[k]);
    g.setIndex(spartaIndex);
    const liningMesh = new THREE.Mesh(lining, bustMat);
    liningMesh.frustumCulled = false;
    bust.add(liningMesh);

    const horseMesh = new THREE.Mesh(horseGeo, horseMat);
    world.add(horseMesh);
    behind.push(horseMesh);
    // Plinth under the hooves.
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.14, 2.3), propMat);
    plinth.position.set(-0.4, -0.07, 0);
    world.add(plinth);
    behind.push(plinth);
    // The cavity behind the gate: an inside-out box (its open front is culled).
    const G = HORSE.gate,
      back = HORSE.hingeZ - 0.75,
      front = HORSE.hingeZ + 0.06;
    const cav = new THREE.Mesh(
      new THREE.BoxGeometry(G.x1 - G.x0, G.y1 - G.y0, front - back),
      cavMat,
    );
    cav.position.set(HORSE.doorX, (G.y0 + G.y1) / 2, (back + front) / 2);
    world.add(cav);
    behind.push(cav);
    // Rope ladder: two rails and rungs; y is the depth along it (0 top, 1 bottom).
    const P = [],
      I = [];
    const quad = (a, b, c, d) => {
      const o = P.length / 3;
      P.push(...a, ...b, ...c, ...d);
      I.push(o, o + 1, o + 2, o, o + 2, o + 3);
    };
    for (const x of [-0.13, 0.13])
      for (let k = 0; k < 40; k++) {
        const s0 = k / 40,
          s1 = (k + 1) / 40;
        quad([x - 0.012, s0, 0], [x + 0.012, s0, 0], [x + 0.012, s1, 0], [x - 0.012, s1, 0]);
        quad([x, s0, -0.012], [x, s0, 0.012], [x, s1, 0.012], [x, s1, -0.012]);
      }
    for (let k = 0; k < 12; k++) {
      const s = (k + 0.5) / 12;
      quad(
        [-0.13, s - 0.006, 0],
        [0.13, s - 0.006, 0],
        [0.13, s + 0.006, 0],
        [-0.13, s + 0.006, 0],
      );
    }
    const lad = new THREE.BufferGeometry();
    lad.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    lad.setIndex(I);
    lad.computeVertexNormals();
    ladder = new THREE.Mesh(lad, ladderMat);
    ladder.frustumCulled = false;
    world.add(ladder);

    for (let s = 0; s < HORSE.soldiers; s++) {
      const m =
        s === HORSE.heroId
          ? new THREE.Mesh(heroGeo, heroMat)
          : new THREE.Mesh(soldierGeo, soldierMat);
      m.matrixAutoUpdate = false;
      m.frustumCulled = false;
      // Each soldier has its own stride: set just before it is drawn.
      m.userData.run = 0;
      m.userData.phase = 0;
      m.userData.bones = Array.from({ length: 11 }, () => new THREE.Matrix4());
      m.onBeforeRender = (r, sc, cam, geo, mat) => {
        mat.uniforms.uRun.value = m.userData.run;
        mat.uniforms.uPhase.value = m.userData.phase;
        mat.uniforms.uBones.value = m.userData.bones;
        mat.uniformsNeedUpdate = true;
      };
      world.add(m);
      soldiers.push(m);
    }

    // The canary chest, beside where the charge stops: a box with two bands,
    // a round lid hinged at the back, and gold inside.
    // Two of them, side by side, each with its lid and its gold.
    chest = new THREE.Group();
    world.add(chest);
    lid = [];
    mound = [];
    HORSE.chests.forEach(([px, pz, ry, size]) => {
      const one = new THREE.Group();
      one.position.set(px, 0, pz);
      one.rotation.y = ry;
      one.scale.setScalar(size);
      chest.add(one);
      const c = one;
      c.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 0.32).translate(0, 0.13, 0), chestMat));
      for (const x of [-0.17, 0.17])
        c.add(
          new THREE.Mesh(
            new THREE.BoxGeometry(0.035, 0.266, 0.332).translate(x, 0.133, 0),
            bandMat,
          ),
        );
      const md = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 18, 10).scale(1.15, 0.42, 0.7).translate(0, 0.25, 0),
        goldMat,
      );
      c.add(md);
      mound.push(md);
      const ld = new THREE.Group();
      ld.position.set(0, 0.26, -0.16);
      ld.add(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.16, 0.5, 20, 1, false, 0, Math.PI)
            .rotateZ(Math.PI / 2)
            .translate(0, 0, 0.16),
          chestMat,
        ),
      );
      for (const x of [-0.17, 0.17])
        ld.add(
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.166, 0.166, 0.035, 20, 1, false, 0, Math.PI)
              .rotateZ(Math.PI / 2)
              .translate(x, 0, 0.16),
            bandMat,
          ),
        );
      c.add(ld);
      lid.push(ld);
    });
    // Every coin in the scene, one instanced mesh: the canary payments, the
    // treasury's stacks, and the coins falling into it and leaving it.
    coins = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.016, 20),
      goldMat,
      700,
    );
    coins.frustumCulled = false;
    coins.count = 0;
    world.add(coins);

    // Wheels under the plinth: the horse is rolled in.
    for (const x of [-3.1, -0.4, 2.3])
      for (const z of [-1.22, 1.22]) {
        const w = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.32, 0.12, 20).rotateX(Math.PI / 2),
          propMat,
        );
        w.position.set(x, -0.1, z);
        world.add(w);
        wheels.push(w);
        behind.push(w);
      }

    // Troy's gate: a wall across the horse's path, an opening with a lintel,
    // a tower either side, battlements, and two leaves that swing inward.
    const GW = HORSE.gateway,
      gp = [];
    const gbox = (w, h, d, x, y, z) => gp.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    const side = GW.len - GW.w / 2;
    for (const s of [-1, 1])
      gbox(GW.thick, GW.wallH, side, GW.x, GW.wallH / 2, s * (GW.w / 2 + side / 2));
    gbox(GW.thick, GW.wallH - GW.h, GW.w, GW.x, GW.h + (GW.wallH - GW.h) / 2, 0);
    for (let z = -GW.len + 0.4; z < GW.len; z += 1.1)
      gbox(GW.thick + 0.1, 0.7, 0.55, GW.x, GW.wallH + 0.35, z);
    for (const s of [-1, 1]) {
      const tz = s * GW.towerZ;
      gp.push(
        new THREE.CylinderGeometry(GW.towerR, GW.towerR + 0.15, GW.towerH, 28).translate(
          GW.x,
          GW.towerH / 2,
          tz,
        ),
      );
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        gbox(
          0.5,
          0.7,
          0.5,
          GW.x + (GW.towerR - 0.15) * Math.cos(a),
          GW.towerH + 0.35,
          tz + (GW.towerR - 0.15) * Math.sin(a),
        );
      }
    }
    gateway = new THREE.Group();
    gateway.add(new THREE.Mesh(mergeGeo(gp), stoneMat));
    // The leaves, hinged at the sides of the opening on the outside face, so
    // they swing out of the way rather than across the view from inside.
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(GW.x - GW.thick / 2 - 0.14, 0, (s * GW.w) / 2); // hinged on the inner face: the gate swings in
      pivot.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(0.25, GW.h, GW.w / 2).translate(0, GW.h / 2, (-s * GW.w) / 4),
          leafMat,
        ),
      );
      pivot.userData.s = s;
      gateway.add(pivot);
      leaves.push(pivot);
    }
    // The light within: a bright wall of air just past the opening, and a fan
    // of light on the ground spilling out through it towards whoever waits.
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(GW.w * 1.6, GW.h * 1.15)
        .rotateY(-Math.PI / 2)
        .translate(GW.x + GW.thick / 2 + 1.2, GW.h * 0.55, 0),
      glowMat,
    );
    const sp = new THREE.BufferGeometry(),
      L = 4.5,
      x0 = GW.x - GW.thick / 2,
      yy = 0.012;
    sp.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [
          x0,
          yy,
          -GW.w / 2,
          x0,
          yy,
          GW.w / 2,
          x0 - L,
          yy,
          GW.w * 0.85,
          x0,
          yy,
          -GW.w / 2,
          x0 - L,
          yy,
          GW.w * 0.85,
          x0 - L,
          yy,
          -GW.w * 0.85,
        ],
        3,
      ),
    );
    sp.computeVertexNormals();
    const spill = new THREE.Mesh(sp, spillMat);
    spill.material.side = THREE.DoubleSide;
    lightIn.push(glow, spill);
    gateway.add(glow, spill);
    // In the doorway, just inside, a Trojan facing the army: he waves them in.
    guard = new THREE.Mesh(soldierGeo, guardMat);
    guard.position.set(GW.x - 1.8, 0, 0);
    guard.rotation.y = -Math.PI / 2;
    guard.scale.setScalar(HORSE.soldierScale * 1.6);
    guard.userData.bones = Array.from({ length: 11 }, () => new THREE.Matrix4());
    guard.onBeforeRender = (r, sc, cam, geo, mat) => {
      mat.uniforms.uRun.value = 0;
      mat.uniforms.uPhase.value = 0;
      mat.uniforms.uBones.value = guard.userData.bones;
      mat.uniformsNeedUpdate = true;
    };
    lightIn.push(guard);
    gateway.add(guard);
    for (const m of gateway.children) m.frustumCulled = false;
    scene.add(gateway);

    // Troy: a curtain wall with battlements and round towers behind the horse,
    // roofs of the city behind it, and the moon.
    const parts = [];
    const box = (w, h, d, x, y, z) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    const W = HORSE.troy;
    box(W.x1 - W.x0, W.h, 1.4, (W.x0 + W.x1) / 2, W.h / 2, W.z);
    for (let x = W.x0 + 0.4; x < W.x1; x += 1.1) box(0.55, 0.6, 1.5, x, W.h + 0.3, W.z);
    for (const x of W.towers) {
      parts.push(
        new THREE.CylinderGeometry(1.4, 1.55, W.h + 2.2, 24).translate(x, (W.h + 2.2) / 2, W.z),
      );
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        box(0.5, 0.6, 0.5, x + 1.3 * Math.cos(a), W.h + 2.5, W.z + 1.3 * Math.sin(a));
      }
    }
    for (let i = 0; i < 16; i++) {
      const x = W.x0 + 2 + i * ((W.x1 - W.x0 - 4) / 15) + Math.sin(i * 7.3) * 0.6,
        h = W.h + 0.6 + 2.6 * Math.abs(Math.sin(i * 2.17)),
        z = W.z - 3 - 2.5 * Math.abs(Math.sin(i * 3.7));
      box(1.8, h, 1.8, x, h / 2, z);
      parts.push(
        new THREE.ConeGeometry(1.35, 1.1, 4).rotateY(Math.PI / 4).translate(x, h + 0.55, z),
      );
    }
    // The citadel on the hill, highest of all.
    box(6, W.h + 6, 4, W.citadel, (W.h + 6) / 2, W.z - 9);
    parts.push(
      new THREE.ConeGeometry(3.6, 2.2, 4)
        .rotateY(Math.PI / 4)
        .scale(1.2, 1, 0.8)
        .translate(W.citadel, W.h + 7.1, W.z - 9),
    );
    const cg = mergeGeo(parts);
    troy = new THREE.Group();
    troy.add(new THREE.Mesh(cg, cityMat));
    troy.add(
      new THREE.Mesh(new THREE.SphereGeometry(2.6, 32, 16).translate(...HORSE.moon), moonMat),
    );
    for (const m of troy.children) m.frustumCulled = false;
    world.add(troy);
    return cloud;
  });

  // Many simple shapes as one geometry (one draw).
  function mergeGeo(parts) {
    const P = [],
      N = [];
    for (const g of parts) {
      const f = g.toNonIndexed();
      P.push(...f.attributes.position.array);
      N.push(...f.attributes.normal.array);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
    return g;
  }

  // ---- Soldiers' march: cavity floor → over the gate → down the ladder → a shallow arc ----
  const tip = () => [
    0,
    HORSE.hingeY + HORSE.doorL * Math.cos(HORSE.openAngle),
    HORSE.hingeZ + HORSE.doorL * Math.sin(HORSE.openAngle),
  ];
  const mixv = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  const c01 = (x) => Math.min(Math.max(x, 0), 1);
  function march(id, t) {
    const u = id / (HORSE.soldiers - 1),
      T = tip(),
      f = HORSE.form;
    const p0 = [
      HORSE.doorX + (u - 0.5) * 0.62,
      HORSE.hingeY + 0.005,
      HORSE.hingeZ - 0.14 - (id % 3) * 0.05,
    ];
    const p1 = [HORSE.doorX + (u - 0.5) * 0.3, HORSE.hingeY + 0.005, HORSE.hingeZ + 0.02];
    const p2 = [HORSE.doorX + (u - 0.5) * 0.1, T[1] + 0.01, T[2]];
    const p3 = [p2[0], 0, T[2] + 0.1];
    const p4 = [HORSE.doorX + (u - 0.5) * f.spread, 0, f.z0 + f.arc * (1 - Math.abs(2 * u - 1))];
    const a = c01(t / 0.2),
      b = c01((t - 0.2) / 0.15),
      c = c01((t - 0.35) / 0.25),
      d = c01((t - 0.6) / 0.4);
    let p = mixv(p0, p1, a);
    p = mixv(p, p2, b);
    p = mixv(p, p3, c);
    p = mixv(p, p4, d * d * (3 - 2 * d));
    if ((a > 0 && a < 1) || (d > 0 && d < 1)) p[1] += Math.abs(Math.sin((a + d) * 20)) * 0.025;
    return p;
  }

  // Point the camera: look at T from distance d, at azimuth az (0 = from +z,
  // positive toward +x) and elevation el, then lens-shift so T lands at
  // (sx, sy) in NDC rather than the centre.
  function aim({ T, d, az, el, sx, sy }) {
    camera.position.set(
      T[0] + d * Math.sin(az) * Math.cos(el),
      T[1] + d * Math.sin(el),
      T[2] + d * Math.cos(az) * Math.cos(el),
    );
    camera.lookAt(T[0], T[1], T[2]);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[8] = -sx;
    camera.projectionMatrix.elements[9] = -sy;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  const q = new THREE.Quaternion();
  const eu = new THREE.Euler(0, 0, 0, "YXZ"),
    v = new THREE.Vector3(),
    sc = new THREE.Vector3();

  // The treasury: stacks of coins in a sunflower spiral, tallest in the middle.
  const rnd = (i) => {
    const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const STACKS = Array.from({ length: 26 }, (_, i) => {
    const r = 0.122 * Math.sqrt(i),
      a = i * 2.39996;
    return {
      x: HORSE.hoard[0] + r * Math.cos(a),
      z: HORSE.hoard[2] + r * Math.sin(a),
      n: Math.max(3, Math.round(22 - i * 0.75 + rnd(i) * 4)),
    };
  });
  const COIN = 0.016;
  const m4 = new THREE.Matrix4();
  const frac = (x) => x - Math.floor(x);
  // Finale storm, with the scroll: the scene turns to dither specks, melts,
  // and the specks gather into the finale; swapped at the height (.5).

  // s = { view, bust, heroTurn, morph, door, exit, charge, red, hero, dim, time, still, proof, lid, econ }
  cloud.update = (s) => {
    const aspect = cloud.width / cloud.height;
    const viewW = VIEW_H * aspect;
    aim(s.view);

    // The scroll storm: dots blow apart, the bust gives way to the horse, they settle.
    const stormA = Math.sin(Math.PI * c01(s.morph)) ** 1.5,
      stormB = 0; // the finale flows instead (cloud.flow)
    const storm = Math.max(stormA, stormB);
    // The finale keeps more of its dots in the air, so the gate and the army read as specks, not as gone.
    const drop = stormB > stormA ? 0.6 : 0.92;
    const showBust = s.morph < 0.5;

    // Bust: in camera space, pivot at its base, sunk below the bottom edge,
    // turning to look where the pointer is.
    const sB = Math.min(SIZE * VIEW_H, ((aspect < 0.8 ? WIDE_PHONE : WIDE) * viewW) / bustWidth);
    const baseY = -VIEW_H / 2 - BLEED * VIEW_H;
    // Stood off-centre (bustShift), he is turned back to face the lens square on.
    const faceYaw =
      showBust && cloud.bustShift
        ? Math.atan2(-viewW * cloud.bustShift, CAM_Z) * (cloud.faceK ?? 1.6)
        : 0;
    eu.set(s.bust.pitch, s.bust.yaw + faceYaw, s.bust.roll || 0, "YXZ");
    q.setFromEuler(eu);
    if (bust) {
      // In the finale he comes back, on the left, Troy behind him.
      const back = showBust ? 0 : s.sinonBack || 0;
      const bx = showBust ? viewW * (cloud.bustShift || 0) : -viewW * FINALE.x * back,
        bs = sB * (1 - (1 - FINALE.scale) * back);
      bust.matrix.compose(v.set(bx, baseY, -CAM_Z), q, sc.set(bs, bs, bs));
      bust.matrixWorldNeedsUpdate = true;
      bust.visible = showBust || back > 0.01;
      bustMat.uniforms.uFade.value = showBust ? 0 : 1 - back;
    }
    world.visible = !showBust;
    // The horse is rolled in through Troy's gate: the whole world slides in
    // from outside the wall (nothing else is out yet), its wheels turning.
    world.position.x = HORSE.rollFrom * (1 - (s.roll ?? 1));
    for (const w of wheels) w.rotation.z = world.position.x / 0.32;
    if (gateway) {
      const gone = s.gateGone || 0;
      gateway.visible = !showBust && gone < 0.999;
      // For the agents the gate stands ahead of the army, its inner face to them
      // (moved while it is out of sight).
      if (s.gateFront) {
        gateway.rotation.y = -Math.PI / 2;
        gateway.position.set(
          HORSE.heroFeet[0] + HORSE.doorX * 0,
          0,
          HORSE.heroFeet[2] + 6.5 - HORSE.gateway.x,
        );
      } else {
        gateway.rotation.y = 0;
        gateway.position.set(0, 0, 0);
      }
      for (const l of leaves) l.rotation.y = l.userData.s * (s.gateOpen || 0) * 1.85;
      stoneMat.uniforms.uFade.value = leafMat.uniforms.uFade.value = gone;
      const lit = s.gateFront ? s.invite || 0 : 0;
      for (const m of lightIn) m.visible = lit > 0.01;
      glowMat.uniforms.uFade.value = Math.max(gone, 1 - lit);
      spillMat.uniforms.uFade.value = Math.max(gone, 1 - lit);
      guardMat.uniforms.uFade.value = Math.max(gone, 1 - lit);
      if (guard && lit > 0.01) poseWave(guard.userData.bones, performance.now() / 1000); // a step back, so the army reads against it
    }
    cloud.bustTopPct = ((VIEW_H / 2 - (baseY + sB)) / VIEW_H) * 100;

    // Gate and ladder.
    horseMat.uniforms.uDoorA.value = s.door * HORSE.openAngle;
    const unroll = c01((s.door - 0.7) / 0.3);
    const T = tip();
    ladderMat.uniforms.uUnroll.value = unroll;
    ladderMat.uniforms.uLadTop.value.set(HORSE.doorX, T[1], T[2]);
    ladderMat.uniforms.uLadBot.value.set(HORSE.doorX, 0.02, T[2] + 0.1);
    const away = s.horseAway || 0,
      gone = away > 0.99;
    if (ladder) ladder.visible = unroll > 0.001 && !gone;
    // Before the gate the camera stands where the horse is: it and its props step out.
    for (const m of behind) m.visible = !gone;
    if (chest) chest.visible = !gone;

    // Soldiers: march out, then charge.
    soldiers.forEach((m, id) => {
      const t = c01(s.exit * (1 + (HORSE.soldiers - 1) * 0.16) - id * 0.16);
      let feet = march(id, t);
      // The army chapter: the line closes into the V they will charge in, the
      // hero at the point, each rank back and out.
      const k = id - HORSE.heroId,
        W = HORSE.wedge,
        zf = HORSE.vee[2];
      const vee = [
        HORSE.doorX + k * W.out + (k ? Math.sign(k) * 0.08 : 0),
        0,
        zf - Math.abs(k) * W.back - (k ? 0.12 : 0),
      ];
      // Timed (motion.js): the outer ranks set off a beat after the middle.
      const vf = c01((s.vform || 0) * 1.4 - (Math.abs(k) / 4) * 0.4);
      if (vf > 0) feet = mixv(feet, vee, vf * vf * (3 - 2 * vf));
      // The charge, in a V behind the hero, kept whole the whole way: the line
      // closes into the V over the first strides, then the V runs as one, to
      // the canary chest (leg 1) and on to the treasury (leg 2).
      const p1 = s.charge || 0,
        p2 = s.charge2 || 0;
      if (p1 > 0) {
        const W = HORSE.wedge,
          z0 = HORSE.vee[2];
        const ox = k * W.out + (k ? Math.sign(k) * 0.08 : 0),
          oz = -Math.abs(k) * W.back - (k ? 0.12 : 0);
        const hz = z0 + (HORSE.stop1[2] - z0) * p1 + (HORSE.heroFeet[2] - HORSE.stop1[2]) * p2;
        // Place in the formation, from the hero: the line's at first, the V's after.
        const L = mixv(march(id, 1), vee, vf),
          into = c01(p1 / 0.3),
          f = into * into * (3 - 2 * into);
        const lx = L[0] - HORSE.doorX,
          lz = L[2] - z0;
        const hx = HORSE.stop1[0] + (HORSE.heroFeet[0] - HORSE.stop1[0]) * p2;
        feet = [hx + lx + (ox - lx) * f, 0, hz + lz + (oz - lz) * f];
      }
      // The stride follows the ground covered; out of step with each other.
      m.userData.run = s.runAmt || 0;
      m.userData.phase = s.runPhase + 0.9 + id * 1.9;
      pose(m.userData.bones, m.userData.phase, m.userData.run);
      const hero = id === HORSE.heroId;
      eu.set(hero ? s.heroTurn.pitch : 0, hero ? s.heroTurn.yaw : 0, 0, "YXZ");
      q.setFromEuler(eu);
      m.matrix.compose(
        v.set(feet[0], feet[1], feet[2]),
        q,
        sc.setScalar(HORSE.soldierScale * (hero ? 1 : 0.95 + 0.1 * ((id * 0.61) % 1))),
      );
      m.matrixWorldNeedsUpdate = true;
      // Inside, they are only seen once the gate is open.
      m.visible = t > 0 || s.door > 0.05;
    });
    // Name tags: where each soldier's head is on screen, just above the helmet.
    if (cloud.onSoldiers) {
      world.updateMatrixWorld();
      const pts = soldiers.map((m) => {
        v.setFromMatrixPosition(m.matrix);
        v.applyMatrix4(world.matrixWorld).project(camera);
        const fy = ((1 - v.y) / 2) * cloud.height; // the feet
        v.setFromMatrixPosition(m.matrix);
        v.y += HORSE.soldierScale * 0.41 + 0.06;
        v.applyMatrix4(world.matrixWorld).project(camera);
        return { x: ((v.x + 1) / 2) * cloud.width, y: ((1 - v.y) / 2) * cloud.height, fy, z: v.z };
      });
      cloud.onSoldiers(pts, s.tags || 0);
    }
    // Proof: the chest resolves out of the dots as the charge comes in, then its
    // lid opens and the canary payments arc into it. The treasury grows from
    // nothing: coins fall onto the stacks, and a few leave to pay its way.
    if (chest) {
      const appear = s.proof || 0,
        open = s.lid || 0,
        grow = s.econ || 0,
        t = s.time;
      chest.visible = appear > 0.001 && (s.horseAway || 0) < 0.99;
      lid.forEach((l, i) => {
        l.rotation.x = -c01(open * 1.15 - i * 0.15) * 1.9;
      });
      for (const md of mound) md.visible = open > 0.15;
      let n = 0;
      const put = (x, y, z, rx, ry) => {
        eu.set(rx, ry, 0, "YXZ");
        q.setFromEuler(eu);
        m4.compose(v.set(x, y, z), q, sc.setScalar(1));
        coins.setMatrixAt(n++, m4);
      };
      const Hd = HORSE.hoard;
      const live = s.coinsLive ?? 1; // the flying coins belong to the proof and the treasury
      if (live && open > 0.6 && appear > 0.5)
        for (let j = 0; j < 8; j++) {
          const C = HORSE.chests[j % 2],
            u = frac(t / 2.4 + j / 8),
            e = u * u * (3 - 2 * u) * 0.4 + u * 0.6;
          put(
            C[0] + 0.3 * (1 - e),
            0.27 + 1.3 * (1 - e) + 0.35 * 4 * e * (1 - e),
            C[1] + 1.1 * (1 - e),
            u * 9 + j,
            j,
          );
        }
      if (grow > 0.01) {
        STACKS.forEach((st, i) => {
          const h = Math.round(st.n * grow);
          for (let k = 0; k < h; k++)
            put(
              st.x + (rnd(i * 31 + k) - 0.5) * 0.012,
              COIN * (k + 0.5),
              st.z + (rnd(i * 17 + k) - 0.5) * 0.012,
              (rnd(k + i) - 0.5) * 0.06,
              rnd(k * 3 + i) * 6,
            );
        });
        // Income: coins dropping onto the stacks.
        if (live)
          for (let j = 0; j < 7; j++) {
            const u = frac(t / 1.7 + j / 7),
              st = STACKS[(j * 5) % STACKS.length];
            put(st.x, COIN * Math.round(st.n * grow) + 1.4 * (1 - u * u), st.z, u * 7 + j, j);
          }
        // Spending: a coin now and then leaving for the model calls.
        if (live && grow > 0.5)
          for (let j = 0; j < 2; j++) {
            const u = frac(t / 2.9 + j / 2);
            put(Hd[0] - 1.3 * u, 0.32 + 1.2 * u + 0.4 * 4 * u * (1 - u), Hd[2] - 0.5 * u, u * 8, j);
          }
      }
      coins.count = n;
      coins.visible = !s.gateFront && (s.troy || 0) < 0.99; // no coins before the gate: the agents' scene is the army and the gate
      coins.instanceMatrix.needsUpdate = true;
      // In the finale the camp steps back: only the horse stands before Troy.
      const night = s.troy || 0;
      chestMat.uniforms.uFade.value = bandMat.uniforms.uFade.value = Math.max(
        1 - appear,
        s.hero * 0.85,
        night,
      );
      goldMat.uniforms.uFade.value = Math.max(s.hero * 0.85, night);
      if (night > 0.99) chest.visible = false;
    }

    // The finale: Troy resolves out of the dots behind the horse.
    if (troy) {
      troy.visible = (s.troy || 0) > 0.001;
      cityMat.uniforms.uFade.value = moonMat.uniforms.uFade.value = 1 - (s.troy || 0);
    }

    // When the camera meets the hero, the rest of the scene steps back.
    soldierFade = Math.max(s.hero * 0.22, s.troy || 0);
    soldierMat.uniforms.uFade.value = soldierFade;
    heroMat.uniforms.uFade.value = s.troy || 0;
    for (const m of soldiers) if ((s.troy || 0) > 0.99) m.visible = false;
    const hAway = s.horseAway || 0;
    // In the finale the horse stands back behind Sinon, in shadow, so he reads first; on a phone,
    // where Sinon fills the screen as in the hero, it leaves altogether.
    const behindSinon = (s.sinonBack || 0) * (innerWidth < 768 ? 1 : 0.5);
    horseMat.uniforms.uFade.value = Math.max(
      s.hero * 0.78,
      s.red * 0.35 * (1 - (s.troy || 0)),
      hAway,
      behindSinon,
    );
    propMat.uniforms.uFade.value = Math.max(s.hero * 0.78, hAway, behindSinon + 0.2);
    ladderMat.uniforms.uFade.value = Math.max(s.hero * 0.78, hAway, behindSinon);

    shared.uTime.value = s.time;
    ditherMat.uniforms.uDim.value = s.dim;
    // The breach turns the ink red; in the finale it returns to the opening's, with Sinon.
    const redInk = s.red * (1 - (s.sinonBack || 0));
    ditherMat.uniforms.uInk.value.copy(INK).lerp(RED_DIM, redInk);
    displayMat.uniforms.uGlow.value.copy(GLOW).lerp(RED, redInk * 0.6);
    displayMat.uniforms.uStorm.value = storm;
    displayMat.uniforms.uDrop.value = drop;
    const melt = stormB > stormA;
    displayMat.uniforms.uAmp.value = melt ? 0.2 : 0.5;
    // Melting: the specks sink and run sideways, and rise back up into shape.
    displayMat.uniforms.uBias.value.set(melt ? 0.04 : 0.125, melt ? -0.3 : 0.25);
    displayMat.uniforms.uTime.value = s.time;
    cloud.storm = storm;

    // Where the head is on screen, for the title's see-through window.
    if (bust && showBust) {
      bust.updateMatrixWorld(true);
      v.set(HEAD.x, HEAD.y, HEAD.z).applyMatrix4(bust.matrixWorld).project(camera);
      const k = (sB / VIEW_H) * cloud.height;
      cloud.headPx = {
        x: ((v.x + 1) / 2) * cloud.width,
        y: ((1 - v.y) / 2) * cloud.height,
        w: HEAD.w * k,
        h: HEAD.h * k,
      };
    }
    cloud.onPlace?.();
  };

  // Flow API (motion.js): hold each end, pair their dots, play by uP.
  const drawScene = () => {
    const W = sceneRT.width,
      H = sceneRT.height;
    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    ditherMat.uniforms.tScene.value = sceneRT.texture;
    ditherMat.uniforms.uRes.value.set(W, H);
    ditherMat.uniforms.uCell.value = DOT_CSS * (W / cloud.width);
    runPass(ditherMat, ditherRT);
  };
  cloud.snapshot = (slot) => {
    if (!bust) return;
    drawScene();
    shots[slot] = grab();
  };
  cloud.flowReady = () => !!flowPts;
  cloud.dropFlow = () => {
    if (!flowPts) return;
    flowScene.remove(flowPts);
    flowPts.geometry.dispose();
    flowPts = null;
    shots[0] = shots[1] = null;
  };
  cloud.buildFlow = () => {
    const [A, B] = shots;
    if (!A || !B || !A.order.length || !B.order.length) return;
    const N = Math.max(A.order.length, B.order.length),
      na = A.order.length,
      nb = B.order.length;
    const from = new Float32Array(N * 2),
      to = new Float32Array(N * 2),
      ca = new Float32Array(N * 4),
      cb = new Float32Array(N * 4);
    const seed = new Float32Array(N),
      delay = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      const a = A.order[Math.floor((k * na) / N)],
        b = B.order[Math.floor((k * nb) / N)];
      from[2 * k] = A.pos[2 * a];
      from[2 * k + 1] = A.pos[2 * a + 1];
      to[2 * k] = B.pos[2 * b];
      to[2 * k + 1] = B.pos[2 * b + 1];
      for (let c = 0; c < 4; c++) {
        ca[4 * k + c] = A.col[4 * a + c];
        cb[4 * k + c] = B.col[4 * b + c];
      }
      const h = Math.sin(k * 12.9898) * 43758.5453;
      seed[k] = h - Math.floor(h);
      // A wave: the top of the picture leaves first and the rest follows down.
      delay[k] = 0.25 * (1 - (from[2 * k + 1] * 0.5 + 0.5)) + 0.1 * seed[k];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute("aFrom", new THREE.BufferAttribute(from, 2));
    g.setAttribute("aTo", new THREE.BufferAttribute(to, 2));
    g.setAttribute("aColA", new THREE.BufferAttribute(ca, 4));
    g.setAttribute("aColB", new THREE.BufferAttribute(cb, 4));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    g.setAttribute("aDelay", new THREE.BufferAttribute(delay, 1));
    flowPts = new THREE.Points(g, flowMat);
    flowPts.frustumCulled = false;
    flowMat.uniforms.uSize.value = A.cell * 0.9;
    flowScene.add(flowPts);
  };
  cloud.flow = (p) => {
    flowP = p;
  };

  // ---- Frame: scene → dither → simulation → display ----
  let acc = 0;
  const STEP = 1 / 60;
  let flowTime = 0;
  cloud.render = (dt, { sim = true } = {}) => {
    if (!bust) return;
    const W = sceneRT.width,
      H = sceneRT.height;
    if (flowPts && flowP >= 0) {
      flowTime += dt;
      flowMat.uniforms.uP.value = flowP;
      flowMat.uniforms.uTime.value = flowTime;
      renderer.setRenderTarget(null);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, false, false);
      renderer.render(flowScene, fsCam);
      return;
    }

    // Pointer, smoothed for the look; raw for the simulation.
    const ease = (tau) => 1 - Math.exp(-dt / tau);
    ptr.hover += ((ptr.on && sim ? 1 : 0) - ptr.hover) * ease(0.25);
    if (ptr.on) {
      if (ptr.sx < -1e3) {
        ptr.sx = ptr.x;
        ptr.sy = ptr.y;
      }
      ptr.sx += (ptr.x - ptr.sx) * ease(0.12);
      ptr.sy += (ptr.y - ptr.sy) * ease(0.12);
    }
    shared.uHover.value = ptr.hover;
    shared.uPointer.value.set(ptr.sx * W, ptr.sy * H);
    shared.uRadiusPx.value = 0.14 * H;

    renderer.setRenderTarget(sceneRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    ditherMat.uniforms.tScene.value = sceneRT.texture;
    ditherMat.uniforms.uRes.value.set(W, H);
    ditherMat.uniforms.uCell.value = DOT_CSS * (W / cloud.width);
    runPass(ditherMat, ditherRT);

    if (sim) {
      const n = Math.floor((acc + dt) / STEP),
        steps = Math.min(n, 4);
      acc = Math.max(0, acc + dt - n * STEP);
      const from = ptr.px === null ? [ptr.x, ptr.y] : [ptr.px, ptr.py];
      for (let i = 0; i < steps; i++) {
        const f0 = i / steps,
          f1 = (i + 1) / steps;
        burstMat.uniforms.uA.value.set(
          from[0] + (ptr.x - from[0]) * f0,
          from[1] + (ptr.y - from[1]) * f0,
        );
        burstMat.uniforms.uB.value.set(
          from[0] + (ptr.x - from[0]) * f1,
          from[1] + (ptr.y - from[1]) * f1,
        );
        burstMat.uniforms.uHover.value = ptr.on ? 1 : 0;
        burstMat.uniforms.tPrev.value = burst[0].texture;
        runPass(burstMat, burst[1]);
        burst.reverse();
        lagMat.uniforms.tBurst.value = burst[0].texture;
        lagMat.uniforms.tPrev.value = lag[0].texture;
        runPass(lagMat, lag[1]);
        lag.reverse();
      }
      if (ptr.on) {
        ptr.px = ptr.x;
        ptr.py = ptr.y;
      }
    }

    displayMat.uniforms.tDither.value = ditherRT.texture;
    displayMat.uniforms.tField.value = lag[0].texture;
    displayMat.uniforms.uRes.value.set(W, H);
    displayMat.uniforms.uAspect.value = W / H;
    displayMat.uniforms.uCell.value = PARTICLE;
    renderer.setRenderTarget(null);
    renderer.clear(true, false, false);
    runPass(displayMat, null);
  };

  new ResizeObserver(() => {
    const w = stage.clientWidth,
      h = stage.clientHeight;
    if (!w || !h) return;
    cloud.width = w;
    cloud.height = h;
    renderer.setSize(w, h, false);
    let W = Math.round(w * dpr),
      H = Math.round(h * dpr);
    const cap = Math.min(renderer.capabilities.maxTextureSize, 4096),
      big = Math.max(W, H);
    if (big > cap) {
      W = Math.round((W * cap) / big);
      H = Math.round((H * cap) / big);
    }
    sceneRT.setSize(W, H);
    ditherRT.setSize(W, H);
    let fw = Math.round(W * 0.4),
      fh = Math.round(H * 0.4);
    const fb = Math.max(fw, fh);
    if (fb > 512) {
      fw = Math.round((fw * 512) / fb);
      fh = Math.round((fh * 512) / fb);
    }
    for (const t of [...burst, ...lag]) {
      t.setSize(fw, fh);
      renderer.setRenderTarget(t);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
    }
    renderer.setRenderTarget(null);
    burstMat.uniforms.uAspect.value = W / H;
    camera.aspect = w / h;
    cloud.onResize?.();
  }).observe(stage);

  return cloud;
}
