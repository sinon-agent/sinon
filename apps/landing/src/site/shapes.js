// Shapes: the scene's fixed numbers, and the reader for the baked meshes.
//
// The horse and the soldiers are scans, baked to meshes offline
// (tools/meshbake.mjs): a real horse carved as a wooden statue, and a
// helmeted classical statue turned into a screaming hoplite with a raised
// sword, a shield, a crest, a kilt and a cloak.

import { MeshoptDecoder } from "meshoptimizer/decoder";
import * as THREE from "three";

// Bytes per vertex in a packed model (scripts/pack-meshes.mjs).
const PACKED_STRIDE = 24;

// ---------- Scene constants (horse units: ground y = 0, head toward −x, gate on +z) ----------

// The gate: a hatch in the belly flank, hinged along its bottom edge
// (must match GATE in tools/meshbake.mjs; hingeZ is printed by the bake).
const GATE = { x0: -0.4, x1: 0.4, y0: 2.08, y1: 2.82 };

export const HORSE = {
  height: 4.75,
  gate: GATE,
  doorX: (GATE.x0 + GATE.x1) / 2,
  hingeY: GATE.y0,
  hingeZ: 0.59,
  doorL: GATE.y1 - GATE.y0,
  openAngle: 1.95, // radians the gate swings out and down (≈112°)
  soldiers: 9,
  heroId: 4, // the soldier the camera ends up face to face with
  // Where the soldiers form up after climbing down (spread along x, depth z0 + arc).
  form: { spread: 3.4, z0: 2.1, arc: 0 }, // a straight line
  // The charge ends in a wedge behind the hero: each rank this far back and out.
  wedge: { back: 0.42, out: 0.33 },
  // The charge runs at the camera in two legs: to the canary chest, then on to the treasury.
  soldierScale: 1.5, // soldier units → world (a soldier is 0.41 to the helmet top)
};
// Where the hero stops after each leg of the charge (feet on the ground):
// first at the canary chest, then a little further on, at the treasury.
// The army: they walk forward from their line, clear of the horse's cart, into a
// V with the hero at this point.
HORSE.vee = [HORSE.doorX, 0, HORSE.form.z0 + 1.6];
HORSE.stop1 = [HORSE.doorX, 0, 5.4];
HORSE.heroFeet = [HORSE.doorX - 1.2, 0, 7.9]; // the second leg bears left, past the chest
// Proof: the canary chest, in front of the first stop and a little right,
// clear of the wedge as it bears left on. The treasury: Sinon's hoard, at the hero's left hand
// and a pace in front of where he ends up.
HORSE.chest = [HORSE.stop1[0] + 2.2, 0, HORSE.stop1[2] + 0.7]; // level with the front of the V   // just right of the right-hand end of the V
// The two chests, side by side: [x, z, turn, size]; the second smaller, on the right.
HORSE.chests = [
  [HORSE.chest[0], HORSE.chest[2], -0.35, 1],
  [HORSE.chest[0] + 0.38, HORSE.chest[2] - 0.45, -0.55, 0.68],
];
HORSE.hoard = [HORSE.heroFeet[0] - 0.55, 0, HORSE.heroFeet[2] + 1.25];
// Troy's gate, which the horse is wheeled in through: a wall across the
// horse's path behind its tail (x), the opening (width along z, height),
// and the towers either side.
HORSE.gateway = {
  x: 4.8,
  w: 3.8,
  h: 6.2,
  wallH: 7.4,
  len: 18,
  thick: 1.4,
  towerR: 1.7,
  towerH: 10.2,
  towerZ: 3.6,
};
HORSE.rollFrom = 13; // how far outside the gate the horse starts (x)
// The finale: Troy's wall behind the horse (x span, z, height, towers) and the moon.
HORSE.troy = { x0: -36, x1: 7, z: -11, h: 4.2, towers: [-30, -21, -12.5, -4, 5], citadel: -15 };
HORSE.moon = [13, 11.5, -45];

// Materials, as baked. Horse: 0 wood, 1 rebate round the gate, 2 gate.
// Soldier: 0 skin, 1 helmet, 2 crest, 3 steel, 4 shield, 5 rim, 6 lambda,
// 7 mouth, 8 teeth, 9 leather, 10 cloak.
export const HM = { WOOD: 0, REBATE: 1, DOOR: 2, ROPE: 3 };

// The soldier's skeleton (soldier units, rest pose; printed by the bake).
// Bones: 0 pelvis, 1 thigh L, 2 shin L, 3 thigh R, 4 shin R, 5 spine, 6 chest,
// 7 head, 8 sword arm, 9 foot L, 10 foot R. Each turns about its joint, under its parent.
export const RIG = {
  parent: [-1, 0, 1, 0, 3, 0, 5, 6, 6, 2, 4],
  joint: [
    [0, 0.2, 0.004], // pelvis
    [-0.0266, 0.185, 0.0087], // hip L (the forward leg)
    [0.0023, 0.105, 0.0605], // knee L
    [0.0361, 0.185, 0.0103], // hip R
    [0.0326, 0.105, -0.0009], // knee R
    [0, 0.235, 0], // spine
    [0, 0.275, 0], // chest
    [0.005, 0.338, 0.008], // neck
    [-0.042, 0.3, 0], // right shoulder (sword)
    [-0.0087, 0.028, 0.0445], // ankle L
    [0.0198, 0.028, -0.0156], // ankle R
  ],
};

// A baked mesh: u32 vertices, u32 indices, f32 scale, pad, i16 xyz, i8 normal,
// u8 material, u8 occlusion, u8 leg, u8 sword-arm weight, u8 jaw weight
// (each padded to 4 bytes), u8×4 bone indices, u8×4 bone weights, u32 indices.
// Undoes the last steps of scripts/pack-meshes.mjs: gunzips a packed model,
// decodes its meshopt vertex and index streams, and lays them out the way
// parseMesh() reads a .mesh file.
export async function unpackMesh(packed) {
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"));
  const src = new Uint8Array(await new Response(stream).arrayBuffer());
  const head = new DataView(src.buffer, 0, 24);
  const nv = head.getUint32(0, true),
    ni = head.getUint32(4, true),
    vBytes = head.getUint32(16, true),
    iBytes = head.getUint32(20, true);
  await MeshoptDecoder.ready;
  const vtx = new Uint8Array(nv * PACKED_STRIDE);
  MeshoptDecoder.decodeVertexBuffer(vtx, nv, PACKED_STRIDE, src.subarray(24, 24 + vBytes));
  const index = new Uint32Array(ni);
  MeshoptDecoder.decodeIndexBuffer(
    new Uint8Array(index.buffer),
    ni,
    4,
    src.subarray(24 + vBytes, 24 + vBytes + iBytes),
  );

  const pad = (x) => (x + 3) & ~3;
  // The .mesh layout: header, positions, normals, then one plane per field.
  const oN = 16 + pad(nv * 6),
    oM = oN + pad(nv * 3),
    oO = oM + pad(nv),
    oL = oO + pad(nv),
    oA = oL + pad(nv),
    oJ = oA + pad(nv),
    oB = oJ + pad(nv),
    oW = oB + nv * 4,
    oI = oW + nv * 4;
  const out = new Uint8Array(oI + ni * 4);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, nv, true);
  dv.setUint32(4, ni, true);
  out.set(src.subarray(8, 16), 8);
  // Fields of one packed vertex, in order: [offset in the .mesh, bytes].
  const fields = [
    [16, 6],
    [oN, 3],
    [oM, 1],
    [oO, 1],
    [oL, 1],
    [oA, 1],
    [oJ, 1],
    [oB, 4],
    [oW, 4],
  ];
  for (let v = 0; v < nv; v++) {
    let at = v * PACKED_STRIDE;
    for (const [o, k] of fields) {
      out.set(vtx.subarray(at, at + k), o + v * k);
      at += k;
    }
  }
  out.set(new Uint8Array(index.buffer), oI);
  return out.buffer;
}

export function parseMesh(buf) {
  const dv = new DataView(buf);
  const nv = dv.getUint32(0, true),
    ni = dv.getUint32(4, true),
    scale = dv.getFloat32(8, true);
  const pad = (x) => (x + 3) & ~3;
  const oP = 16,
    oN = oP + pad(nv * 6),
    oM = oN + pad(nv * 3),
    oO = oM + pad(nv);
  const oL = oO + pad(nv),
    oA = oL + pad(nv),
    oJ = oA + pad(nv),
    oB = oJ + pad(nv),
    oW = oB + nv * 4,
    oI = oW + nv * 4;
  const rig = (o, k) => {
    const a = new Float32Array(nv),
      b = new Uint8Array(buf, o, nv);
    for (let i = 0; i < nv; i++) a[i] = b[i] / k;
    return new THREE.BufferAttribute(a, 1);
  };
  const q = new Int16Array(buf, oP, nv * 3),
    qn = new Int8Array(buf, oN, nv * 3),
    qm = new Uint8Array(buf, oM, nv),
    qo = new Uint8Array(buf, oO, nv);
  const pos = new Float32Array(nv * 3),
    nrm = new Float32Array(nv * 3),
    mat = new Float32Array(nv),
    occ = new Float32Array(nv);
  for (let i = 0; i < nv * 3; i++) {
    pos[i] = q[i] * scale;
    nrm[i] = qn[i] / 127;
  }
  for (let i = 0; i < nv; i++) {
    mat[i] = qm[i];
    occ[i] = qo[i] / 255;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  g.setAttribute("aMat", new THREE.BufferAttribute(mat, 1));
  g.setAttribute("aOcc", new THREE.BufferAttribute(occ, 1));
  g.setAttribute("aLeg", rig(oL, 1));
  g.setAttribute("aArm", rig(oA, 255));
  g.setAttribute("aJaw", rig(oJ, 255));
  const bi = new Float32Array(nv * 4),
    bw = new Float32Array(nv * 4),
    rb = new Uint8Array(buf, oB, nv * 4),
    rw = new Uint8Array(buf, oW, nv * 4);
  for (let i = 0; i < nv * 4; i++) {
    bi[i] = rb[i];
    bw[i] = rw[i] / 255;
  }
  g.setAttribute("aBone", new THREE.BufferAttribute(bi, 4));
  g.setAttribute("aBoneW", new THREE.BufferAttribute(bw, 4));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, oI, ni), 1));
  return g;
}
