// Packs the baked .mesh files into the small .bin files the page loads.
//
//   node scripts/pack-meshes.mjs <dir with .mesh files>
//
// Each model is simplified to a share of its triangles (RATIO). The simplifier
// only drops triangles and never moves a vertex, so every surviving vertex
// keeps its position, normal, material, occlusion and rig weights; borders
// between materials (eye openings, cloak, crest) are locked so they stay sharp.
// The result is reordered for compression, encoded with the meshopt codec and
// gzipped. The page undoes the last two steps in unpackMesh()
// (src/site/shapes.js), which rebuilds the layout parseMesh() reads.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { gzipSync } from "node:zlib";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

// Share of triangles kept. The bust is seen closest, so it keeps the most.
const RATIO = { bust: 0.25, horse: 0.1, soldier: 0.12, hero: 0.14 };
// Bytes per vertex in the packed stream (see interleave()); a multiple of 4.
const STRIDE = 24;
const pad = (x) => (x + 3) & ~3;

function offsets(nv) {
  const oN = 16 + pad(nv * 6),
    oM = oN + pad(nv * 3),
    oO = oM + pad(nv),
    oL = oO + pad(nv),
    oA = oL + pad(nv),
    oJ = oA + pad(nv),
    oB = oJ + pad(nv),
    oW = oB + nv * 4,
    oI = oW + nv * 4;
  return { oN, oM, oO, oL, oA, oJ, oB, oW, oI };
}

function read(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const nv = dv.getUint32(0, true),
    ni = dv.getUint32(4, true);
  const o = offsets(nv);
  const bytes = (at, n) => buf.subarray(at, at + n);
  return {
    nv,
    ni,
    head: bytes(8, 8),
    pos: new Int16Array(Uint8Array.from(bytes(16, nv * 6)).buffer),
    vtx: [
      [bytes(o.oN, nv * 3), 3],
      [bytes(o.oM, nv), 1],
      [bytes(o.oO, nv), 1],
      [bytes(o.oL, nv), 1],
      [bytes(o.oA, nv), 1],
      [bytes(o.oJ, nv), 1],
      [bytes(o.oB, nv * 4), 4],
      [bytes(o.oW, nv * 4), 4],
    ],
    mat: bytes(o.oM, nv),
    nrm: new Int8Array(Uint8Array.from(bytes(o.oN, nv * 3)).buffer),
    occ: bytes(o.oO, nv),
    index: new Uint32Array(Uint8Array.from(bytes(o.oI, ni * 4)).buffer),
  };
}

function simplify(m, ratio, scale) {
  const { nv, index, mat } = m;
  const positions = new Float32Array(nv * 3);
  for (let i = 0; i < nv * 3; i++) positions[i] = m.pos[i] * scale;
  const attrs = new Float32Array(nv * 5);
  for (let i = 0; i < nv; i++) {
    attrs.set(
      [m.nrm[i * 3] / 127, m.nrm[i * 3 + 1] / 127, m.nrm[i * 3 + 2] / 127, mat[i], m.occ[i] / 255],
      i * 5,
    );
  }
  const lock = new Uint8Array(nv);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (mat[a] !== mat[b] || mat[a] !== mat[c]) lock[a] = lock[b] = lock[c] = 1;
  }
  const target = Math.floor((index.length * ratio) / 3) * 3;
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(
    index,
    positions,
    3,
    attrs,
    5,
    [0.5, 0.5, 0.5, 2, 0.5],
    lock,
    target,
    0.05,
    ["Prune"],
  );
  return kept;
}

// One vertex: position (6), normal (3), material, occlusion, leg, arm, jaw,
// bone indices (4), bone weights (4), 2 bytes of padding.
function interleave(m, remap, count) {
  const out = new Uint8Array(count * STRIDE);
  const pos = new Uint8Array(m.pos.buffer);
  for (let v = 0; v < m.nv; v++) {
    const r = remap[v];
    if (r === 0xffffffff || r >= count) continue;
    let at = r * STRIDE;
    out.set(pos.subarray(v * 6, v * 6 + 6), at);
    at += 6;
    for (const [src, k] of m.vtx) {
      out.set(src.subarray(v * k, v * k + k), at);
      at += k;
    }
  }
  return out;
}

function pack(buf, name) {
  const m = read(buf);
  const scale = new DataView(buf.buffer, buf.byteOffset + 8, 4).getFloat32(0, true);
  const kept = simplify(m, RATIO[name], scale);
  // Reorders for the cache and for compression; rewrites `kept` in place to
  // the new vertex numbers and returns the old -> new map.
  const [remap, count] = MeshoptEncoder.reorderMesh(kept, true, true);
  const index = kept;
  const vertices = MeshoptEncoder.encodeVertexBuffer(interleave(m, remap, count), count, STRIDE);
  const indices = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(index.buffer), index.length, 4);
  const head = new Uint8Array(24);
  const dv = new DataView(head.buffer);
  dv.setUint32(0, count, true);
  dv.setUint32(4, index.length, true);
  head.set(m.head, 8);
  dv.setUint32(16, vertices.byteLength, true);
  dv.setUint32(20, indices.byteLength, true);
  return {
    bin: gzipSync(Buffer.concat([head, vertices, indices]), { level: 9 }),
    tris: index.length / 3,
  };
}

const dir = process.argv[2];
if (!dir) throw new Error("usage: node scripts/pack-meshes.mjs <dir with .mesh files>");
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
const out = new URL("../public/assets/", import.meta.url).pathname;
let total = 0;
for (const name of Object.keys(RATIO)) {
  const file = join(dir, `${name}.mesh`);
  if (!readdirSync(dir).includes(basename(file))) continue;
  const raw = readFileSync(file);
  const { bin, tris } = pack(raw, name);
  writeFileSync(join(out, `${name}.bin`), bin);
  total += bin.byteLength;
  console.log(`${name}: ${raw.byteLength} -> ${bin.byteLength} bytes, ${tris} triangles`);
}
console.log(`total ${total} bytes`);
