// Bake a Forge sculpt spec into a model the tank can load (glTF JSON with the geometry inlined as
// base64, because artifacts serve neither .glb nor data: URIs). Also accepts an existing .glb.
// usage (from the repo root):
//   node prototypes/sweet-sea/tools/bake.mjs <spec.json|model.glb> <out.gltf.json>
// Prints one JSON line with the mesh stats. Vertex colours (COLOR_0) and zones (_ZONE → the
// `_zone` attribute in three.js) come through; textures, if the GLB has one, are written next to
// the output as <name>.<ext>.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, basename, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const forge = resolve(here, '../../../tools/forge/src');
const [src, out] = process.argv.slice(2);
if (!src || !out) { console.error('usage: bake.mjs <spec.json|model.glb> <out.gltf.json>'); process.exit(2); }

let glb, stats = {};
if (extname(src).toLowerCase() === '.glb') glb = readFileSync(src);
else {
  const { meshSpec } = await import(resolve(forge, 'mesh.mjs'));
  const { writeGlb } = await import(resolve(forge, 'glb.mjs'));
  const spec = JSON.parse(readFileSync(src, 'utf8'));
  const mesh = meshSpec(spec);
  stats = mesh.stats;
  if (stats.clippedByBounds) console.error('warning: the surface touches spec.bounds and is cut open; enlarge bounds');
  glb = writeGlb(mesh, { name: spec.name ?? basename(src), material: spec.material });
}

const n = glb.readUInt32LE(12);
const j = JSON.parse(glb.subarray(20, 20 + n));
const bin = glb.subarray(20 + n + 8);
let geo = bin;
mkdirSync(dirname(out), { recursive: true });
if (j.images?.length) {
  const img = j.images[0], view = j.bufferViews[img.bufferView];
  if (img.bufferView !== j.bufferViews.length - 1) throw new Error('expected the image to be the last buffer view');
  const ext = img.mimeType === 'image/png' ? 'png' : 'jpg';
  const texName = basename(out).replace(/\.gltf\.json$/, '') + '.' + ext;
  writeFileSync(resolve(dirname(out), texName), bin.subarray(view.byteOffset, view.byteOffset + view.byteLength));
  geo = bin.subarray(0, view.byteOffset);
  j.bufferViews.pop(); j.images = [{ uri: texName, mimeType: img.mimeType }];
}
j.buffers = [{ byteLength: geo.length }];
j.extras = { ...(j.extras ?? {}), binBase64: Buffer.from(geo).toString('base64') };
writeFileSync(out, JSON.stringify(j));
console.log(JSON.stringify({ ok: true, out, bytes: JSON.stringify(j).length, ...stats }));
