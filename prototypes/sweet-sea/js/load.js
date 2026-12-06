// load.js: model loading shared by every creature.
// Models ship as glTF JSON with the geometry as base64 in extras.binBase64 (artifacts serve neither
// .glb nor data: fetches). This rebuilds a GLB in memory and parses it; textures load relative to
// the .gltf.json file.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();

/** @param {string|URL} url absolute URL of a .gltf.json file */
export async function loadModel(url) {
  url = new URL(url, location.href);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.pathname}: HTTP ${res.status}`);
  const j = await res.json();
  const raw = atob(j.extras.binBase64); delete j.extras.binBase64;
  const bin = new Uint8Array((raw.length + 3) & ~3);
  for (let i = 0; i < raw.length; i++) bin[i] = raw.charCodeAt(i);
  let json = new TextEncoder().encode(JSON.stringify(j));
  const jl = (json.length + 3) & ~3, pad = new Uint8Array(jl).fill(0x20); pad.set(json); json = pad;
  const glb = new ArrayBuffer(12 + 8 + jl + 8 + bin.length), dv = new DataView(glb), u8 = new Uint8Array(glb);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, glb.byteLength, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(json, 20);
  dv.setUint32(20 + jl, bin.length, true); dv.setUint32(24 + jl, 0x004e4942, true); u8.set(bin, 28 + jl);
  return loader.parseAsync(glb, new URL('./', url).href);
}

/** the first mesh in a loaded glTF */
export const meshOf = (g) => { let m; g.scene.traverse((o) => { if (o.isMesh && !m) m = o; }); return m; };
