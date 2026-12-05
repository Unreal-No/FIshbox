import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(process.cwd() + '/package.json')
const { PNG } = require('pngjs'); const jpeg = require('jpeg-js')
const { writeGlb } = await import(process.cwd() + '/src/glb.mjs')
// usage (from tools/forge): node ../../prototypes/jelly-cupcake-draft/tools/split.mjs <jelly-cupcake.glb> <outDir>
// Splits the uploaded jellyfish-cupcake model into the jelly (re-centred on its bell) and the cupcake.
const [src, outDir, ycut = '0.068', ybell = '0.087', yfrost = '0.064'] = process.argv.slice(2)
const ytop = +yfrost
const b = readFileSync(src); const n = b.readUInt32LE(12)
const j = JSON.parse(b.subarray(20, 20 + n)); const bin = b.subarray(20 + n + 8)
const acc = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView]; const C = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array; const k = { VEC3: 3, VEC2: 2, SCALAR: 1 }[a.type]; const o = bin.byteOffset + v.byteOffset + (a.byteOffset ?? 0); return new C(bin.buffer.slice(o, o + a.count * k * C.BYTES_PER_ELEMENT)) }
const p = j.meshes[0].primitives[0]
const P = acc(p.attributes.POSITION), N = acc(p.attributes.NORMAL), T = acc(p.attributes.TEXCOORD_0), I = acc(p.indices)
const bv = j.bufferViews[j.images[0].bufferView]
const img = PNG.sync.read(Buffer.from(bin.buffer, bin.byteOffset + bv.byteOffset, bv.byteLength))
const tex = jpeg.encode({ width: img.width, height: img.height, data: img.data }, 88).data
const col = (v) => { const px = Math.min(img.width - 1, Math.floor(T[2 * v] * img.width)), py = Math.min(img.height - 1, Math.floor(T[2 * v + 1] * img.height)); const q = (py * img.width + px) * 4; return [img.data[q], img.data[q + 1], img.data[q + 2]] }
const yc = +ycut, yb = +ybell
const jellyTri = [], cupTri = []
for (let t = 0; t < I.length; t += 3) {
  let y = 0, blue = 0
  for (let k = 0; k < 3; k++) { const v = I[t + k]; y += P[3 * v + 1] / 3; const [R, , B] = col(v); if (B - R > 30) blue++ }
  if (y > yb || (y > yc && blue >= 2)) jellyTri.push(I[t], I[t + 1], I[t + 2])
  else if (y < ytop) cupTri.push(I[t], I[t + 1], I[t + 2]) // frosting above ytop is replaced by a clean mound in the page
}
function part(tris, name, recentre) {
  const map = new Map(), pos = [], nor = [], uv = []
  const idx = tris.map((v) => { if (!map.has(v)) { map.set(v, pos.length / 3); pos.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]); nor.push(N[3 * v], N[3 * v + 1], N[3 * v + 2]); uv.push(T[2 * v], T[2 * v + 1]) } return map.get(v) })
  // world units: scale so the full model is 1.5 tall; jelly re-centred on its bell axis
  const S = 10
  let oy = 0; if (recentre) oy = yb
  for (let i = 0; i < pos.length; i += 3) { pos[i] *= S; pos[i + 1] = (pos[i + 1] - oy) * S; pos[i + 2] *= S }
  const vc = pos.length / 3
  const mesh = { positions: new Float32Array(pos), normals: new Float32Array(nor), uvs: new Float32Array(uv), indices: new Uint32Array(idx), colors: new Float32Array(vc * 3).fill(1), zones: new Float32Array(vc), zoneNames: ['body'], texture: { mime: 'image/jpeg', data: tex } }
  writeFileSync(`${outDir}/${name}.glb`, writeGlb(mesh, { name, material: { roughness: 0.4 } }))
  console.log(name, 'verts', vc, 'tris', idx.length / 3)
}
part(jellyTri, 'jelly', true); part(cupTri, 'cup', false)
