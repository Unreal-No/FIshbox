// Bake the crab's Forge specs into media/*.gltf.json, simplified to a triangle budget.
// Forge's marching cubes need a fine grid for the macaron's frilly foot (~150k triangles); the
// simplifier (meshoptimizer, colour- and zone-aware) keeps the shape and the ruffle at a fraction of
// that. Output format is the same as tools/bake.mjs (glTF JSON with the buffer inlined as base64).
//
// usage (from the repo root):
//   MESHOPT=<dir containing node_modules/meshoptimizer> node prototypes/sweet-sea/creatures/crab/specs/bake.mjs [name…]
//   (npm i meshoptimizer@0.22.0 in any scratch folder; it is a build-time tool only)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const forge = resolve(here, '../../../../../tools/forge/src');
const media = resolve(here, '../media');
const { meshSpec } = await import(pathToFileURL(resolve(forge, 'mesh.mjs')).href);
const { writeGlb } = await import(pathToFileURL(resolve(forge, 'glb.mjs')).href);
const mo = process.env.MESHOPT ? resolve(process.env.MESHOPT, 'node_modules/meshoptimizer/index.module.js') : 'meshoptimizer';
const { MeshoptSimplifier: S } = await import(mo.startsWith('/') ? pathToFileURL(mo).href : mo);
await S.ready;
S.useExperimentalFeatures = true;

// output → [spec, triangle budget]. The macaron has two levels of detail: the crab's own shell is
// seen in close-ups; the tower's three (smaller, further back) use the lighter one.
const BUDGET = { macaron: ['macaron', 14000], 'macaron-lo': ['macaron', 10000], claw: ['claw', 1700], finger: ['finger', 700] };
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(BUDGET);
mkdirSync(media, { recursive: true });

for (const name of names) {
  const [specName, budget] = BUDGET[name];
  const spec = JSON.parse(readFileSync(resolve(here, specName + '.json'), 'utf8'));
  const m = meshSpec(spec);
  if (m.stats.clippedByBounds) console.error(`warning: ${name} touches its bounds`);
  const nv = m.positions.length / 3;
  // attributes the simplifier tries to keep: colour (strong) and zone (very strong, keeps borders)
  const attr = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) { attr.set(m.colors.subarray(i * 3, i * 3 + 3), i * 4); attr[i * 4 + 3] = m.zones[i]; }
  const [idx, err] = S.simplifyWithAttributes(m.indices, m.positions, 3, attr, 4, [0.6, 0.6, 0.6, 2], null, budget * 3, 0.02);
  // compact: keep only the vertices still used
  const remap = new Int32Array(nv).fill(-1); let n = 0;
  for (const v of idx) if (remap[v] < 0) remap[v] = n++;
  const pick = (src, k) => { const o = new Float32Array(n * k); for (let v = 0; v < nv; v++) if (remap[v] >= 0) o.set(src.subarray(v * k, v * k + k), remap[v] * k); return o; };
  const mesh = {
    positions: pick(m.positions, 3), normals: pick(m.normals, 3), colors: pick(m.colors, 3), zones: pick(m.zones, 1),
    zoneNames: m.zoneNames, indices: Uint32Array.from(idx, (v) => remap[v]),
  };
  const glb = writeGlb(mesh, { name: spec.name, material: spec.material });
  const jl = glb.readUInt32LE(12), j = JSON.parse(glb.subarray(20, 20 + jl)), bin = glb.subarray(20 + jl + 8);
  j.buffers = [{ byteLength: bin.length }];
  j.extras = { binBase64: Buffer.from(bin).toString('base64') };
  const outFile = resolve(media, name + '.gltf.json');
  writeFileSync(outFile, JSON.stringify(j));
  // also a .glb for `forge render` reviews (not shipped)
  if (process.env.GLB_DIR) writeFileSync(resolve(process.env.GLB_DIR, name + '.glb'), glb);
  console.log(JSON.stringify({ name, from: m.stats.triangles, triangles: idx.length / 3, vertices: n, error: +err.toFixed(5), zones: m.zoneNames, bytes: JSON.stringify(j).length }));
}
