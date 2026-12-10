// Drop hidden triangles from a baked .gltf.json: those whose three vertex normals all point within
// `cos` of the given direction and lie within radius `rmax` (xz, relative to the bbox centre) of the axis.
// usage: node cull.mjs <in> <out> <dirX,dirY,dirZ> <cos> <rmaxFrac> [dry]
import { readFileSync, writeFileSync } from 'node:fs';
const [inp, out, dirS, cosS, rS, dry] = process.argv.slice(2);
const dir = dirS.split(',').map(Number), cmin = +cosS, rfrac = +rS;
const j = JSON.parse(readFileSync(inp, 'utf8'));
const bin = Buffer.from(j.extras.binBase64, 'base64');
const prim = j.meshes[0].primitives[0];
const acc = (i) => j.accessors[i];
const view = (a) => { const v = j.bufferViews[a.bufferView]; return (v.byteOffset ?? 0) + (a.byteOffset ?? 0); };
const pa = acc(prim.attributes.POSITION), na = acc(prim.attributes.NORMAL), ia = acc(prim.indices);
const P = new Float32Array(bin.buffer.slice(bin.byteOffset + view(pa), bin.byteOffset + view(pa) + pa.count * 12));
const N = new Float32Array(bin.buffer.slice(bin.byteOffset + view(na), bin.byteOffset + view(na) + na.count * 12));
const I = new Uint32Array(bin.buffer.slice(bin.byteOffset + view(ia), bin.byteOffset + view(ia) + ia.count * 4));
const cx = (pa.min[0] + pa.max[0]) / 2, cz = (pa.min[2] + pa.max[2]) / 2, R = Math.max(pa.max[0] - pa.min[0], pa.max[2] - pa.min[2]) / 2;
const keep = [];
let dropped = 0;
for (let t = 0; t < I.length; t += 3) {
  let hide = true;
  for (let c = 0; c < 3; c++) {
    const v = I[t + c];
    const d = N[v * 3] * dir[0] + N[v * 3 + 1] * dir[1] + N[v * 3 + 2] * dir[2];
    const r = Math.hypot(P[v * 3] - cx, P[v * 3 + 2] - cz);
    if (d < cmin || r > rfrac * R) hide = false;
  }
  if (hide) dropped++; else keep.push(I[t], I[t + 1], I[t + 2]);
}
console.log(JSON.stringify({ tris: I.length / 3, dropped }));
if (dry) process.exit();
// write the new index buffer at the end of the binary (old one left unreferenced, then repacked)
const NI = Uint32Array.from(keep);
const nb = Buffer.concat([bin.subarray(0, view(ia)), Buffer.from(NI.buffer), bin.subarray(view(ia) + ia.count * 4)]);
const delta = NI.byteLength - ia.count * 4, iv = j.bufferViews[ia.bufferView], ivOff = iv.byteOffset ?? 0;
iv.byteLength = NI.byteLength;
for (const v of j.bufferViews) if (v !== iv && (v.byteOffset ?? 0) > ivOff) v.byteOffset += delta;
ia.count = NI.length;
j.buffers = [{ byteLength: nb.length }];
j.extras.binBase64 = nb.toString('base64');
writeFileSync(out, JSON.stringify(j));
