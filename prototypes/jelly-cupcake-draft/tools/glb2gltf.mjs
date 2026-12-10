// Artifacts can't serve .glb: rewrite a GLB as glTF JSON (geometry as base64 in extras.binBase64) + its texture as a .jpg/.png file.
// usage: node glb2gltf.mjs in.glb out-dir name
import { readFileSync, writeFileSync } from 'node:fs'
const [src, dir, name] = process.argv.slice(2)
const b = readFileSync(src); const n = b.readUInt32LE(12)
const j = JSON.parse(b.subarray(20, 20 + n)); const bin = b.subarray(20 + n + 8)
const img = j.images[0], view = j.bufferViews[img.bufferView]
const ext = img.mimeType === 'image/png' ? 'png' : 'jpg'
writeFileSync(`${dir}/${name}.${ext}`, bin.subarray(view.byteOffset, view.byteOffset + view.byteLength))
const texName = process.argv[5] ?? `${name}.${ext}`
// the image is the last buffer view: drop its bytes from the buffer
if (img.bufferView !== j.bufferViews.length - 1) throw new Error('expected the image to be the last buffer view')
const geo = bin.subarray(0, view.byteOffset)
j.bufferViews.pop(); j.images = [{ uri: texName, mimeType: img.mimeType }]
// geometry rides along as base64 in extras; the page rebuilds a GLB in memory (pages may not fetch data: URIs)
j.buffers = [{ byteLength: geo.length }]
j.extras = { ...(j.extras ?? {}), binBase64: geo.toString('base64') }
writeFileSync(`${dir}/${name}.gltf.json`, JSON.stringify(j))
console.log(name, geo.length, 'bytes geometry')
