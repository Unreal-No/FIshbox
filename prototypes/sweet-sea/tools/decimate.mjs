// Decimate a baked .gltf.json (Forge bake output, geometry inlined as base64) with meshoptimizer.
// Keeps every vertex attribute (only the index buffer is simplified, then unused vertices are dropped).
// usage: node decimate.mjs <in.gltf.json> <out.gltf.json> <targetTris> [maxError=0.004] [colorW=1] [normalW=0.4]
import { readFileSync, writeFileSync } from 'node:fs';
// meshoptimizer: set MESHOPT to its folder, or it is looked up in the repo's pnpm store
const { MeshoptSimplifier: S } = await import(process.env.MESHOPT ? process.env.MESHOPT + '/index.js' : new URL('../../../node_modules/.pnpm/meshoptimizer@1.1.1/node_modules/meshoptimizer/index.js', import.meta.url).href);
await S.ready;
const [inp, out, tgt, errA, cwA, nwA] = process.argv.slice(2);
const target = +tgt, maxErr = +(errA ?? 0.004), cw = +(cwA ?? 1), nw = +(nwA ?? 0.4);
const j = JSON.parse(readFileSync(inp, 'utf8'));
const bin = Buffer.from(j.extras.binBase64, 'base64');
if (j.meshes.length !== 1 || j.meshes[0].primitives.length !== 1) throw new Error('one mesh, one primitive expected');
const prim = j.meshes[0].primitives[0];
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const read = (ai) => {
  const a = j.accessors[ai], v = j.bufferViews[a.bufferView], n = a.count * NC[a.type];
  const off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  if (a.componentType === 5126) return new Float32Array(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * 4));
  if (a.componentType === 5125) return new Uint32Array(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * 4));
  if (a.componentType === 5123) return Uint32Array.from(new Uint16Array(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * 2)));
  throw new Error('component type ' + a.componentType);
};
const names = Object.keys(prim.attributes);
const attrs = Object.fromEntries(names.map((k) => [k, read(prim.attributes[k])]));
let idx = read(prim.indices);
const pos = attrs.POSITION, nv = pos.length / 3;
// optional: drop triangles entirely above YCUT first (as a runtime trim would)
if (process.env.YCUT) {
  const yc = +process.env.YCUT, k = [];
  for (let t = 0; t < idx.length; t += 3) if (Math.min(pos[idx[t] * 3 + 1], pos[idx[t + 1] * 3 + 1], pos[idx[t + 2] * 3 + 1]) <= yc) k.push(idx[t], idx[t + 1], idx[t + 2]);
  idx = Uint32Array.from(k);
}
const FLAGS = process.env.FLAGS ? process.env.FLAGS.split(',') : [];
// attribute stream for the error metric: normal, colour, zone (zone weighted high: keep borders)
const comps = [];
if (attrs.NORMAL) comps.push([attrs.NORMAL, 3, nw]);
if (attrs.COLOR_0) comps.push([attrs.COLOR_0, attrs.COLOR_0.length / nv, cw]);
if (attrs._ZONE) comps.push([attrs._ZONE, 1, 1]);
if (attrs.TEXCOORD_0) comps.push([attrs.TEXCOORD_0, 2, 2]);
const stride = comps.reduce((s, c) => s + c[1], 0);
const A = new Float32Array(nv * stride), W = [];
let o = 0;
for (const [arr, n, w] of comps) { for (let i = 0; i < nv; i++) for (let c = 0; c < n; c++) A[i * stride + o + c] = arr[i * n + c]; for (let c = 0; c < n; c++) W.push(w); o += n; }
const [ni, err] = S.simplifyWithAttributes(idx, pos, 3, A, stride, W, null, target * 3, maxErr, FLAGS);
// compact
const remap = new Int32Array(nv).fill(-1); let m = 0;
const outIdx = new Uint32Array(ni.length);
for (let i = 0; i < ni.length; i++) { const v = ni[i]; if (remap[v] < 0) remap[v] = m++; outIdx[i] = remap[v]; }
const outAttrs = {};
for (const k of names) {
  const src = attrs[k], n = src.length / nv, dst = new Float32Array(m * n);
  for (let v = 0; v < nv; v++) if (remap[v] >= 0) for (let c = 0; c < n; c++) dst[remap[v] * n + c] = src[v * n + c];
  outAttrs[k] = dst;
}
// rebuild buffers
const chunks = []; let off = 0; const views = [], accs = [];
const push = (arr, target, acc) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); views.push({ buffer: 0, byteOffset: off, byteLength: b.length, target }); chunks.push(b); off += b.length; accs.push({ ...acc, bufferView: views.length - 1 }); return accs.length - 1; };
const newPrim = { ...prim, attributes: {} };
for (const k of names) {
  const a = j.accessors[prim.attributes[k]], n = NC[a.type], acc = { componentType: 5126, count: m, type: a.type };
  if (k === 'POSITION') { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let v = 0; v < m; v++) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], outAttrs[k][v * 3 + c]); mx[c] = Math.max(mx[c], outAttrs[k][v * 3 + c]); } acc.min = mn; acc.max = mx; }
  newPrim.attributes[k] = push(outAttrs[k], 34962, acc);
}
newPrim.indices = push(outIdx, 34963, { componentType: 5125, count: outIdx.length, type: 'SCALAR' });
const geo = Buffer.concat(chunks);
j.accessors = accs; j.bufferViews = views; j.meshes[0].primitives = [newPrim];
j.buffers = [{ byteLength: geo.length }];
j.extras = { ...j.extras, binBase64: geo.toString('base64') };
writeFileSync(out, JSON.stringify(j));
console.log(JSON.stringify({ in: { verts: nv, tris: idx.length / 3 }, out: { verts: m, tris: outIdx.length / 3 }, error: +err.toFixed(5), bytes: JSON.stringify(j).length }));
