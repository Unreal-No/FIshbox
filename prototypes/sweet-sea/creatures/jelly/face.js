// face.js: the jelly's personality layer: blinking, gaze, idle moods (owner: character agent).
// The face is painted into the texture (eyes, mouth, cheeks on the +Z side of the bell). This module
// adds thin "skin" patches over the painted eyes (eyelids) and cheeks (blush), and returns small pose
// offsets that main.js adds on top of the brain's pose.
//
// How the lids work: each patch is a subset of the jelly's own triangles (shared vertex buffers) drawn
// with a clone of the jelly material, so it bends with the vertex shader exactly like the body and is
// lit identically. Its fragment shader works in the mesh's rest-pose XY (a front projection), where the
// painted eyes are ellipses measured from the model (see EYES). Inside the ellipse it paints skin from
// a small texture baked at load time from the jelly's own paint with the eye "inpainted" away, so a
// closing lid is the surrounding skin itself, not a sticker. The lid line is drawn in the eye's own
// dark ink colour.
//
// Pitch (nodding / looking up and down) has no slot in the pose main.js builds, so it is applied here
// by rotating jellyMesh (a child of the group) about the middle of the bell; the lids are children of
// jellyMesh and follow.
import * as THREE from 'three';

// Painted features in the mesh's rest pose, front projection (x right, y up, model units). Measured by
// rasterising the mesh from +Z with its texture, segmenting the dark eye blobs (convex hull, so the
// glossy highlights count as eye) and fitting an ellipse by second moments.
//   c: centre, r: [semi-major, semi-minor], a: angle of the major axis (deg, from +x)
const EYES = [
  { c: [-0.1521, 0.3199], r: [0.0440, 0.0371], a: 17.7 },
  { c: [0.1849, 0.3192], r: [0.0385, 0.0342], a: 115.2 },
];
const CHEEKS = [
  { c: [-0.246, 0.258], r: [0.055, 0.045], a: 14.6 },
  { c: [0.281, 0.250], r: [0.050, 0.038], a: 124.2 },
];
// lids fully cover the painted ellipse out to COVER_IN (its soft halo and drop shadow included) and fade
// out by COVER_OUT; the baked skin is inpainted inside HOLE and is the original paint outside it
const COVER_IN = 1.12, COVER_OUT = 1.42, HOLE = 1.32;
// the painted open "D" grin (same measurement; the ellipse is fitted loosely around its flat top
// corners). Asleep it is covered by a skin patch the same way, lips closing from above and below
const MOUTH = { c: [0.029, 0.262], r: [0.095, 0.064], a: 0 };
const M_IN = 1.2, M_OUT = 1.45, M_HOLE = 1.38;
const BAKE_N = 96;      // skin texture resolution per eye
const PIVOT_Y = 0.3;    // pitch pivot (mid-bell), model units

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const rand = (a, b) => a + Math.random() * (b - a);

// critically-ish damped spring, semi-implicit, sub-stepped
function spring(k, zeta = 1) {
  const w = Math.sqrt(k);
  return {
    x: 0, v: 0,
    step(dt, target) {
      const n = Math.ceil(dt / 0.008);
      const h = dt / n;
      for (let i = 0; i < n; i++) { this.v += (k * (target - this.x) - 2 * zeta * w * this.v) * h; this.x += this.v * h; }
      return this.x;
    },
  };
}

// ellipse helpers: matrix that maps (p - c) to unit-circle coordinates, and the axis-aligned half extents
function ellipse(f) {
  const t = THREE.MathUtils.degToRad(f.a), c = Math.cos(t), s = Math.sin(t);
  const [a, b] = f.r;
  // rows: projection on the major axis / a, on the minor axis / b
  const m = new THREE.Matrix3().set(c / a, s / a, 0, -s / b, c / b, 0, 0, 0, 1);
  const ext = new THREE.Vector2(Math.sqrt(a * a * c * c + b * b * s * s), Math.sqrt(a * a * s * s + b * b * c * c));
  const rho = (x, y) => { const u = (c * x + s * y) / a, v = (-s * x + c * y) / b; return Math.sqrt(u * u + v * v); };
  return { m, ext, rho, center: new THREE.Vector2(f.c[0], f.c[1]) };
}

// front-facing triangles of the jelly whose vertices come within `rad` of a point (rest pose, XY)
function trisNear(geo, cx, cy, rad) {
  const p = geo.attributes.position, idx = geo.index;
  const out = [];
  const n = idx ? idx.count : p.count;
  for (let i = 0; i < n; i += 3) {
    let near = false, front = true;
    for (let k = 0; k < 3; k++) {
      const v = idx ? idx.getX(i + k) : i + k;
      if (p.getZ(v) < 0.12) front = false;
      const dx = p.getX(v) - cx, dy = p.getY(v) - cy;
      if (dx * dx + dy * dy < rad * rad) near = true;
    }
    if (near && front) for (let k = 0; k < 3; k++) out.push(idx ? idx.getX(i + k) : i + k);
  }
  return out;
}

function patchGeometry(geo, tri) {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) if (geo.attributes[name]) g.setAttribute(name, geo.attributes[name]);
  g.setIndex(tri);
  g.computeBoundingSphere();
  return g;
}

// read the texture's pixels once (the glTF loader gives an ImageBitmap or an <img>)
function texturePixels(map) {
  try {
    const img = map?.image; if (!img) return null;
    const w = img.width, h = img.height;
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0);
    return { w, h, data: cx.getImageData(0, 0, w, h).data, flipY: map.flipY };
  } catch (e) { console.warn('face: could not read the jelly texture', e); return null; }
}
function samplePix(px, u, v, out) {
  const x = clamp(u * px.w - 0.5, 0, px.w - 1.001), y = clamp((px.flipY ? 1 - v : v) * px.h - 0.5, 0, px.h - 1.001);
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  for (let ch = 0; ch < 3; ch++) {
    const at = (xx, yy) => px.data[(yy * px.w + xx) * 4 + ch];
    out[ch] = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  }
  return out;
}

// Bake a square of the jelly's paint around an eye (front projection) and inpaint the eye away with a
// harmonic fill from the surrounding skin. Returns the skin texture and the eye's ink colour.
function bakeEye(geo, tri, px, E, half, hole = HOLE, clean = false) {
  const N = BAKE_N, cx = E.center.x, cy = E.center.y;
  const rgb = new Float32Array(N * N * 3), known = new Uint8Array(N * N), zbuf = new Float32Array(N * N).fill(-9);
  const P = geo.attributes.position, UV = geo.attributes.uv;
  const toPx = (x) => (x - (cx - half)) / (2 * half) * N, toPy = (y) => (y - (cy - half)) / (2 * half) * N;
  const col = [0, 0, 0];
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2];
    const ax = toPx(P.getX(a)), ay = toPy(P.getY(a)), bx = toPx(P.getX(b)), by = toPy(P.getY(b)), qx = toPx(P.getX(c)), qy = toPy(P.getY(c));
    const d = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax);
    if (Math.abs(d) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx, qx))), i1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx, qx)));
    const j0 = Math.max(0, Math.floor(Math.min(ay, by, qy))), j1 = Math.min(N - 1, Math.ceil(Math.max(ay, by, qy)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i + 0.5, y = j + 0.5;
      const l1 = ((x - ax) * (qy - ay) - (y - ay) * (qx - ax)) / d, l2 = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / d, l0 = 1 - l1 - l2;
      if (l0 < -1e-4 || l1 < -1e-4 || l2 < -1e-4) continue;
      const z = l0 * P.getZ(a) + l1 * P.getZ(b) + l2 * P.getZ(c), k = j * N + i;
      if (z <= zbuf[k]) continue;
      zbuf[k] = z;
      samplePix(px, l0 * UV.getX(a) + l1 * UV.getX(b) + l2 * UV.getX(c), l0 * UV.getY(a) + l1 * UV.getY(b) + l2 * UV.getY(c), col);
      rgb[k * 3] = col[0]; rgb[k * 3 + 1] = col[1]; rgb[k * 3 + 2] = col[2]; known[k] = 1;
    }
  }
  // ink: the darkest part of the painted eye
  const inside = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, x = cx - half + (i + 0.5) / N * 2 * half, y = cy - half + (j + 0.5) / N * 2 * half;
    const r = E.rho(x - cx, y - cy);
    if (r < 0.8 && known[k]) inside.push(k);
    if (r < hole) known[k] = 0; // the hole to fill
  }
  // clean: also inpaint stray dark texels in the skin around the hole (UV-seam samples at the edge of
  // a sculpted feature's island, invisible on the mip-mapped body but crisp in this bake)
  if (clean) {
    const lum = (k) => rgb[k * 3] * 0.3 + rgb[k * 3 + 1] * 0.59 + rgb[k * 3 + 2] * 0.11, ring = [];
    for (let k = 0; k < N * N; k++) if (known[k]) ring.push(lum(k));
    ring.sort((p, q) => p - q);
    const med = ring[ring.length >> 1] ?? 0;
    for (let k = 0; k < N * N; k++) if (known[k] && lum(k) < 0.82 * med) known[k] = 0;
  }
  inside.sort((p, q) => (rgb[p * 3] + rgb[p * 3 + 1] + rgb[p * 3 + 2]) - (rgb[q * 3] + rgb[q * 3 + 1] + rgb[q * 3 + 2]));
  const ink = [0, 0, 0], nInk = Math.max(1, Math.floor(inside.length * 0.25));
  for (let n = 0; n < nInk; n++) for (let ch = 0; ch < 3; ch++) ink[ch] += rgb[inside[n] * 3 + ch] / nInk;
  // harmonic fill (SOR), seeded with the mean of the known ring
  const mean = [0, 0, 0]; let cnt = 0;
  for (let k = 0; k < N * N; k++) if (known[k]) { cnt++; for (let ch = 0; ch < 3; ch++) mean[ch] += rgb[k * 3 + ch]; }
  for (let ch = 0; ch < 3; ch++) mean[ch] /= Math.max(1, cnt);
  for (let k = 0; k < N * N; k++) if (!known[k]) for (let ch = 0; ch < 3; ch++) rgb[k * 3 + ch] = mean[ch];
  for (let it = 0; it < 260; it++) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i; if (known[k]) continue;
      for (let ch = 0; ch < 3; ch++) {
        let s = 0, w = 0;
        if (i > 0) { s += rgb[(k - 1) * 3 + ch]; w++; } if (i < N - 1) { s += rgb[(k + 1) * 3 + ch]; w++; }
        if (j > 0) { s += rgb[(k - N) * 3 + ch]; w++; } if (j < N - 1) { s += rgb[(k + N) * 3 + ch]; w++; }
        rgb[k * 3 + ch] += 1.85 * (s / w - rgb[k * 3 + ch]);
      }
    }
  }
  const data = new Uint8Array(N * N * 4);
  for (let k = 0; k < N * N; k++) { for (let ch = 0; ch < 3; ch++) data[k * 4 + ch] = clamp(Math.round(rgb[k * 3 + ch]), 0, 255); data[k * 4 + 3] = 255; }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, ink: new THREE.Color().setRGB(ink[0] / 255, ink[1] / 255, ink[2] / 255, THREE.SRGBColorSpace) };
}

// mean surface normal of the skin ring around a feature (outside the sculpted eyeball)
function ringNormal(geo, tri, E) {
  const P = geo.attributes.position, Nm = geo.attributes.normal, n = new THREE.Vector3();
  for (const v of new Set(tri)) {
    const r = E.rho(P.getX(v) - E.center.x, P.getY(v) - E.center.y);
    if (r > 1.5 && r < 2.2) n.x += Nm.getX(v), n.y += Nm.getY(v), n.z += Nm.getZ(v);
  }
  return n.lengthSq() > 0 ? n.normalize() : new THREE.Vector3(0, 0, 1);
}

function avgPaint(geo, tri, px, E) {
  // mean paint colour near the centre of a feature (for the blush tint)
  const P = geo.attributes.position, UV = geo.attributes.uv, col = [0, 0, 0], acc = [0, 0, 0]; let n = 0;
  for (const v of tri) {
    if (E.rho(P.getX(v) - E.center.x, P.getY(v) - E.center.y) > 0.6) continue;
    samplePix(px, UV.getX(v), UV.getY(v), col); n++;
    for (let ch = 0; ch < 3; ch++) acc[ch] += col[ch];
  }
  if (!n) return new THREE.Color('#ff9cc0');
  return new THREE.Color().setRGB(acc[0] / n / 255, acc[1] / n / 255, acc[2] / n / 255, THREE.SRGBColorSpace);
}

// GLSL for the lid: everything in front-projection eye space
const LID_GLSL = /* glsl */`
  {
    vec2 d = vFaceRest.xy - uFC;
    float rho = length(uFM * d);      // 1 = painted eye outline
    vec2 e = d / uFExt;               // x right, y up, +-1 = the eye's bounding box
    float aay = fwidth(e.y) * 1.1 + 1e-4;
    // the lid covers the eye and its soft halo, then fades out over the untouched paint around it
    float ell = 1.0 - smoothstep(${COVER_IN.toFixed(3)}, ${COVER_OUT.toFixed(3)}, rho);
    float x2 = e.x * e.x;
    // upper lid edge: an arc over the eyeball that sweeps down and flattens into the closed line;
    // near the end the lower lid rises to meet it
    float yU = mix(1.2, uFLine.x, uFLid) + mix(-0.45, uFLine.y, smoothstep(0.35, 1.0, uFLid)) * x2;
    float yL = mix(-1.6, uFLine.x, uFLow) + mix(0.1, uFLine.y, uFLow) * x2;
    float up = smoothstep(yU - aay, yU + aay, e.y);
    float lo = 1.0 - smoothstep(yL - aay, yL + aay, e.y);
    float cover = ell * max(up, lo) * smoothstep(0.0, 0.04, max(uFLid, uFLow));
    vec3 skin = texture2D(uFSkin, d / (2.0 * uFHalf) + 0.5).rgb;
    // a soft fold just above the moving lid edge
    float fold = exp(-max(e.y - yU, 0.0) / 0.2) * up * smoothstep(0.02, 0.2, uFLid) * (1.0 - smoothstep(0.7, 1.0, uFLow));
    skin *= 1.0 - 0.09 * fold;
    // lash line along the lid edge, tapering into the corners of the painted eye
    float w = uFInkW * (1.0 - 0.5 * x2);
    float line = 1.0 - smoothstep(w - aay, w + aay, abs(e.y - yU));
    line *= smoothstep(0.03, 0.2, uFLid) * (1.0 - smoothstep(0.9, 1.06, rho));
    vec3 col = mix(skin, uFInk, line);
    float alpha = max(cover, line) * uFOn;
    if (alpha < 0.002) discard;
    diffuseColor = vec4(col, alpha);
    totalEmissiveRadiance = emissive * col;
    #ifdef FACE_JTEX
      jTex = col; // the body's highlight compression spares the painted features: treat this as skin
    #endif
    // the closed lid lies over the sculpted eyeball: flatten its shading toward the surrounding skin so
    // it reads as a soft lid, not a lit disc
    normal = normalize(mix(normal, normalize(vFaceBaseN), 0.85 * cover));
  }
`;
// GLSL for the sleeping mouth: skin closes over the painted grin from above and below (uFShut), meets
// in a small soft smile line, which rounds into a tiny breathing "o" when fast asleep (uFO).
// Drawn in model units around the mouth centre so the strokes keep their size.
const MOUTH_GLSL = /* glsl */`
  {
    vec2 d = vFaceRest.xy - uFC;
    float rho = length(uFM * d);
    vec2 e = d / uFExt;
    float aay = fwidth(e.y) * 1.1 + 1e-4;
    float ell = 1.0 - smoothstep(${M_IN.toFixed(3)}, ${M_OUT.toFixed(3)}, rho);
    float x2 = e.x * e.x;
    // the lips meet along a gentle curve a little above the middle of the painted mouth
    float yM = 0.22 + 0.18 * x2;
    float yU = mix(1.35, yM, uFShut), yL = mix(-1.35, yM + 0.12, uFShut); // overlap: no seam
    float up = smoothstep(yU - aay, yU + aay, e.y);
    float lo = 1.0 - smoothstep(yL - aay, yL + aay, e.y);
    float cover = ell * max(up, lo) * smoothstep(0.0, 0.05, uFShut);
    vec3 skin = texture2D(uFSkin, d / (2.0 * uFHalf) + 0.5).rgb;
    // a faint crease where the lips meet while they are closing
    skin *= 1.0 - 0.06 * exp(-abs(e.y - yM) / 0.12) * smoothstep(0.3, 0.9, uFShut) * (1.0 - smoothstep(0.8, 1.2, rho));
    float aa = fwidth(d.x) + fwidth(d.y) + 1e-5;
    // closed smile: a short parabola with round caps, thinner at the ends
    float hw = 0.034;
    float px = clamp(d.x, -hw, hw);
    float k = 0.014 / (hw * hw);
    float fy = 0.0 + k * px * px;
    float sd = length(vec2(d.x - px, (d.y - fy) / sqrt(1.0 + 4.0 * k * k * px * px)));
    float sw = 0.0052 * (1.0 - 0.35 * (px * px) / (hw * hw));
    float smile = (1.0 - smoothstep(sw - aa, sw + aa, sd)) * smoothstep(0.75, 1.0, uFShut) * (1.0 - uFO);
    // tiny "o": a soft filled oval with a warm inside
    vec2 oc = (d - vec2(0.0, 0.004)) / (vec2(0.0175, 0.021) * uFOs);
    float od = length(oc);
    float oA = (1.0 - smoothstep(1.0 - aa / 0.018, 1.0 + aa / 0.018, od)) * uFO * smoothstep(0.75, 1.0, uFShut);
    vec3 oCol = mix(uFInk, mix(uFInk, vec3(0.93, 0.45, 0.58), 0.55), smoothstep(0.1, -0.9, oc.y) * (1.0 - smoothstep(0.55, 0.95, od)));
    vec3 col = mix(skin, uFInk, smile);
    col = mix(col, oCol, oA);
    float alpha = max(cover, max(smile, oA)) * uFOn;
    if (alpha < 0.002) discard;
    diffuseColor = vec4(col, alpha);
    totalEmissiveRadiance = emissive * col;
    #ifdef FACE_JTEX
      jTex = col; // the body's highlight compression spares the painted features: treat this as skin
    #endif
    normal = normalize(mix(normal, normalize(vFaceBaseN), 0.9 * cover));
  }
`;
const BLUSH_GLSL = /* glsl */`
  {
    vec2 d = vFaceRest.xy - uFC;
    float rho = length(uFM * d);
    float a = (1.0 - smoothstep(0.2, 1.25, rho)) * uFBlush;
    if (a < 0.002) discard;
    diffuseColor = vec4(uFTint, a);
    totalEmissiveRadiance = emissive * uFTint * 0.8;
  }
`;

function faceMaterial(src, kind, uniforms) {
  const m = src.clone();
  m.transparent = true; m.depthWrite = false; m.side = THREE.FrontSide;
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2;
  if ('transmission' in m) m.transmission = 0;
  const srcCompile = src.onBeforeCompile.bind(src);
  m.onBeforeCompile = (sh, r) => {
    srcCompile(sh, r); // the body's deformation (and its uniforms, shared by reference)
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'varying vec3 vFaceRest, vFaceBaseN;\nuniform vec3 uFBaseN;\n' + sh.vertexShader.replace(/void\s+main\s*\(\s*\)\s*\{/, (s) => s + '\n  vFaceRest = position; vFaceBaseN = normalize(normalMatrix * uFBaseN);');
    const decl = Object.entries(uniforms).map(([k, u]) => {
      const v = u.value;
      const t = v?.isTexture ? 'sampler2D' : v?.isMatrix3 ? 'mat2' : v?.isVector2 ? 'vec2' : v?.isVector3 ? 'vec3' : v?.isColor ? 'vec3' : 'float';
      return t === 'mat2' ? `uniform mat3 ${k}3;` : `uniform ${t} ${k};`;
    }).join('\n');
    const code = kind === 'eye' ? LID_GLSL : kind === 'mouth' ? MOUTH_GLSL : BLUSH_GLSL;
    const jtex = /vec3\s+jTex\b/.test(sh.fragmentShader) ? '#define FACE_JTEX\n' : '';
    let fs = jtex + 'varying vec3 vFaceRest, vFaceBaseN;\n' + decl + '\n#define uFM mat2(uFM3)\n' + sh.fragmentShader;
    const anchors = ['#include <emissivemap_fragment>', '#include <lights_physical_fragment>', '#include <lights_fragment_begin>'];
    const at = anchors.find((a) => fs.includes(a));
    if (at) fs = fs.replace(at, at === anchors[0] ? at + code : code + at);
    else console.warn('face: no anchor for the lid shader');
    sh.fragmentShader = fs;
    if (uniforms.uFM) { sh.uniforms.uFM3 = uniforms.uFM; delete sh.uniforms.uFM; }
  };
  const base = src.customProgramCacheKey.bind(src);
  m.customProgramCacheKey = () => 'jelly-face-' + kind + '|' + base();
  return m;
}

/**
 * @param {THREE.Group} jellyGroup the group main.js moves and rotates (child meshes follow it)
 * @param {THREE.Mesh} jellyMesh the textured jelly mesh (read-only for this module)
 * @param {{deformPoint?: (rest: THREE.Vector3, out?: THREE.Vector3) => THREE.Vector3}} [opts]
 *   deformPoint: where a rest-pose surface point is drawn this frame. Only needed when the body
 *   material does not deform through onBeforeCompile (then the patches cannot share its vertex
 *   shader and are moved rigidly by the deformation of each feature's centre instead).
 * @returns {{update(dt, ctx): {yaw: number, tilt: number, squash: number}}}
 *   ctx = {time, J (brain output), pointer: {active, pos: Vector3}, events, size, sugars?}
 *   (ctx.sugars, if main.js passes fx.sugars, lets the jelly look at the sugar it is chasing)
 */
export function makeFace(jellyGroup, jellyMesh, opts = {}) {
  const geo = jellyMesh.geometry, src = jellyMesh.material;
  const px = texturePixels(src.map);
  // patches share the body's vertex deformation when it lives in onBeforeCompile (exact, per vertex)
  const sharesDeform = src.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  const glued = []; // {mesh, rest} moved by opts.deformPoint when the deformation is not shared
  const glue = (mesh, tri, E) => {
    const P = geo.attributes.position; let z = -Infinity;
    for (const v of tri) if (E.rho(P.getX(v) - E.center.x, P.getY(v) - E.center.y) < 0.5) z = Math.max(z, P.getZ(v));
    glued.push({ mesh, rest: new THREE.Vector3(E.center.x, E.center.y, Number.isFinite(z) ? z : 0.37) });
  };

  /* ---------- eyelid and blush patches ---------- */
  const lids = [], blushes = [];
  for (const f of EYES) {
    const E = ellipse(f);
    const half = Math.max(E.ext.x, E.ext.y) * 1.7;
    const tri = trisNear(geo, E.center.x, E.center.y, half * 1.2);
    const baked = px ? bakeEye(geo, tri, px, E, half) : null;
    const U = {
      uFC: { value: E.center }, uFM: { value: E.m }, uFExt: { value: E.ext }, uFHalf: { value: half },
      uFSkin: { value: baked?.tex ?? new THREE.DataTexture(new Uint8Array([150, 225, 240, 255]), 1, 1) },
      uFInk: { value: baked?.ink ?? new THREE.Color('#1d2235') },
      uFInkW: { value: 0.085 },
      uFLid: { value: 0 }, uFLow: { value: 0 }, uFLine: { value: new THREE.Vector2(-0.28, 0.3) },
      uFOn: { value: baked ? 1 : 0 }, uFBaseN: { value: ringNormal(geo, tri, E) },
    };
    if (U.uFSkin.value.image?.width === 1) U.uFSkin.value.needsUpdate = true;
    const mesh = new THREE.Mesh(patchGeometry(geo, tri), faceMaterial(src, 'eye', U));
    mesh.renderOrder = 2; mesh.name = 'eyelid'; mesh.userData.U = U;
    mesh.raycast = () => {}; // clicks go to the body
    jellyMesh.add(mesh); glue(mesh, tri, E);
    lids.push(U);
  }
  // the sleeping mouth: drawn before the lids (its faded rim holds the original paint, which may reach
  // the corner of an eye)
  let mouthU = null;
  {
    const E = ellipse(MOUTH);
    const half = Math.max(E.ext.x, E.ext.y) * 1.6;
    const tri = trisNear(geo, E.center.x, E.center.y, half * 1.2);
    const baked = px ? bakeEye(geo, tri, px, E, half, M_HOLE, true) : null;
    mouthU = {
      uFC: { value: E.center }, uFM: { value: E.m }, uFExt: { value: E.ext }, uFHalf: { value: half },
      uFSkin: { value: baked?.tex ?? new THREE.DataTexture(new Uint8Array([150, 225, 240, 255]), 1, 1) },
      uFInk: { value: lids[0]?.uFInk.value ?? new THREE.Color('#1d2235') },
      uFShut: { value: 0 }, uFO: { value: 0 }, uFOs: { value: 1 },
      uFOn: { value: baked ? 1 : 0 }, uFBaseN: { value: ringNormal(geo, tri, E) },
    };
    if (mouthU.uFSkin.value.image?.width === 1) mouthU.uFSkin.value.needsUpdate = true;
    const mesh = new THREE.Mesh(patchGeometry(geo, tri), faceMaterial(src, 'mouth', mouthU));
    // the sculpted mouth meets the face with hairline cracks (open edges): seen through them, the patch's
    // own far side fills in with the same skin
    mesh.material.side = THREE.DoubleSide;
    mesh.renderOrder = 1.5; mesh.name = 'sleepMouth'; mesh.userData.U = mouthU; mesh.raycast = () => {};
    jellyMesh.add(mesh); glue(mesh, tri, E);
  }
  for (const f of CHEEKS) {
    const E = ellipse(f);
    const tri = trisNear(geo, E.center.x, E.center.y, Math.max(E.ext.x, E.ext.y) * 1.6);
    let tint = px ? avgPaint(geo, tri, px, E) : new THREE.Color('#ff9cc0');
    // a deeper, warmer version of the painted pink
    const hsl = {}; tint.getHSL(hsl); tint = new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 1.5 + 0.15), hsl.l * 0.9);
    const U = { uFC: { value: E.center }, uFM: { value: E.m }, uFTint: { value: tint }, uFBlush: { value: 0 }, uFBaseN: { value: new THREE.Vector3(0, 0, 1) } };
    const mesh = new THREE.Mesh(patchGeometry(geo, tri), faceMaterial(src, 'blush', U));
    mesh.renderOrder = 2; mesh.name = 'blush'; mesh.userData.U = U; mesh.raycast = () => {};
    jellyMesh.add(mesh); glue(mesh, tri, E);
    blushes.push(U);
  }

  /* ---------- personality state ---------- */
  const sp = {
    yaw: spring(26), pitch: spring(22), tilt: spring(30, 0.85), squash: spring(160, 0.45),
    happy: spring(140), lidBase: spring(14),
  };
  let mouthShut = 0, mouthO = 0;
  sp.squash.x = 1;
  const blink = { next: rand(1.2, 3), t: -1, dur: [0.07, 0.04, 0.17], amt: 1, queue: 0, gap: 0 };
  let homeT = 0, quietT = 0, happyT = 9, happyAge = 9, startleT = 9, curious = 0, lastState = 'home', crouchT = 9;
  const look = { t: rand(2, 4), yaw: 0, pitch: 0, hold: 0 };
  const prevPtr = new THREE.Vector3(), ptrVel = new THREE.Vector3(); let ptrWasActive = false;
  const tmp = new THREE.Vector3(), eyeW = new THREE.Vector3();

  function startBlink(kind = 'normal') {
    if (blink.t >= 0 || blink.gap > 0) return;
    blink.t = 0; blink.amt = 1;
    blink.dur = kind === 'slow' ? [0.22, 0.18, 0.5] : kind === 'quick' ? [0.05, 0.02, 0.12] : [0.07, 0.035, rand(0.15, 0.2)];
    if (kind === 'double') blink.queue = 1;
  }
  function blinkValue(dt) {
    if (blink.gap > 0) { blink.gap -= dt; if (blink.gap <= 0) { blink.t = 0; blink.amt = 0.85; } }
    if (blink.t < 0) return 0;
    blink.t += dt;
    const [c, h, o] = blink.dur;
    let v;
    if (blink.t < c) { const x = blink.t / c; v = x * x; } // quick, accelerating close
    else if (blink.t < c + h) v = 1;
    else if (blink.t < c + h + o) { const x = (blink.t - c - h) / o; v = (1 - x) * (1 - x) * (1 + x); } // slower, settling open
    else { v = 0; blink.t = -1; if (blink.queue) { blink.queue = 0; blink.gap = rand(0.06, 0.12); } }
    return v * blink.amt;
  }

  function update(dt, ctx) {
    const { time, J, pointer, events, size } = ctx;
    const S = size || 1;
    dt = Math.min(dt, 0.05);

    /* events */
    for (const e of events ?? []) {
      if (e.type === 'happy') { happyT = 0; happyAge = 0; quietT = 0; }
      else if (e.type === 'crouch') { crouchT = 0; quietT = 0; startBlink('quick'); } // gathering itself to jump
      else if (e.type === 'touchdown') { if (Math.random() < 0.8) startBlink('quick'); }
      else if (e.type === 'curious') { look.t = 0; look.hold = 0; look.force = true; }
      else if (e.type === 'state') {
        if (e.state === 'launch') { quietT = 0; startBlink('quick'); }
        if (e.state === 'home') { homeT = 0; if (Math.random() < 0.7) startBlink(); }
        if (e.state === 'chase' && lastState !== 'chase') startBlink('quick');
        lastState = e.state;
      }
    }
    const atHome = J.state === 'home' || J.state === 'land';
    homeT = atHome ? homeT + dt : 0;
    quietT += dt;

    /* pointer: velocity, nearness, startle */
    eyeW.set(J.pos.x, J.pos.y + 0.32 * S, 0);
    let near = 0, approach = 0, ptrDist = Infinity;
    if (pointer?.active) {
      if (ptrWasActive) ptrVel.lerp(tmp.copy(pointer.pos).sub(prevPtr).divideScalar(Math.max(dt, 1e-3)), 1 - Math.exp(-dt * 18));
      else ptrVel.set(0, 0, 0);
      prevPtr.copy(pointer.pos);
      const to = tmp.copy(eyeW).sub(pointer.pos); ptrDist = to.length();
      near = 1 - smooth(1.6 * S, 4.2 * S, ptrDist);
      approach = ptrVel.dot(to.divideScalar(Math.max(ptrDist, 1e-3)));
      if (near > 0.05) quietT = Math.min(quietT, 2);
      if (startleT > 2.2 && ptrDist < 2.6 * S && approach > 11 * S) {
        startleT = 0; quietT = 0;
        sp.squash.v -= 1.6; sp.pitch.v -= 1.2; sp.yaw.v += Math.sign(J.pos.x - pointer.pos.x || 1) * 1.5;
        blink.t = -1; blink.next = 0.35; // eyes stay wide for a beat, then a blink
      }
    } else { ptrVel.multiplyScalar(Math.exp(-dt * 8)); }
    ptrWasActive = !!pointer?.active;
    startleT += dt;
    const slowPtr = 1 - smooth(2.5 * S, 7 * S, ptrVel.length());
    curious = damp(curious, near > 0.35 && slowPtr > 0.5 && startleT > 1.2 && J.state !== 'chase' ? 1 : 0, curious < 0.5 ? 1.6 : 2.5, dt);

    /* moods */
    const drowsy = atHome ? smooth(6, 12, Math.min(homeT, quietT)) : 0;
    const asleep = atHome ? smooth(22, 34, Math.min(homeT, quietT)) : 0;
    happyT += dt; happyAge += dt;
    const happyOn = happyT < 1.7 ? 1 : 0;
    const hap = clamp(sp.happy.step(dt, happyOn), 0, 1.05);

    /* gaze target */
    let gx = 0, gy = 0, gw = 0; // world-space offset from the eyes and its weight
    const sugars = ctx.sugars?.filter((s) => !s.eaten);
    if (J.state === 'chase') {
      const s = sugars?.length ? sugars.reduce((a, b) => (a.pos.distanceToSquared(eyeW) < b.pos.distanceToSquared(eyeW) ? a : b)) : null;
      if (s) { gx = s.pos.x - eyeW.x; gy = s.pos.y - eyeW.y; } else { gx = J.vel.x * 0.8; gy = J.vel.y * 0.8; }
      gw = 1;
    } else if (near > 0.01 && startleT > 0.6) {
      gx = pointer.pos.x - eyeW.x; gy = pointer.pos.y - eyeW.y; gw = near;
    }
    // idle glances when nothing holds its attention
    // J.curious (newer brains: a curious pause mid-swim) makes the glances come sooner and wider
    const jCurious = J.curious ?? 0;
    look.t -= dt * (1 + 2 * jCurious);
    if (look.t <= 0) {
      const busy = !atHome && J.state !== 'swim';
      const force = look.force || jCurious > 0.5; look.force = false;
      if (!force && (look.hold > 0 || busy || Math.random() < 0.35)) { look.yaw = 0; look.pitch = 0; look.hold = 0; look.t = rand(2, 5); }
      else {
        const big = force || Math.random() < 0.5;
        look.yaw = rand(0.12, big ? 0.32 : 0.18) * (Math.random() < 0.5 ? -1 : 1) * (1 - 0.6 * drowsy);
        look.pitch = rand(-0.12, 0.08) * (1 - 0.5 * drowsy);
        look.hold = 1; look.t = rand(1.0, 2.6);
        if (big && Math.random() < 0.6) startBlink(); // big glances come with a blink
      }
    }
    const lookW = (1 - gw) * (atHome ? 1 : 0.5 + 0.5 * jCurious) * (1 - asleep);
    const range = 3 * S;
    let yawT = gw * 0.42 * Math.tanh(gx / range) + lookW * look.yaw;
    let pitchT = -gw * 0.24 * Math.tanh(gy / range) + lookW * look.pitch;
    if (!atHome) { yawT *= 0.75; pitchT *= 0.6; } // the swim pose already leans a lot
    // curiosity: lean toward the cursor and cock the head
    const side = Math.sign(gx) || 1;
    let tiltT = curious * -side * 0.12;
    pitchT += curious * 0.05;
    // sleepy: slow sway, nodding head
    const breath = Math.sin(time * Math.PI * 2 / 4.6);
    tiltT += drowsy * 0.025 * Math.sin(time * 0.55) + asleep * 0.03 * Math.sin(time * 0.31);
    pitchT += asleep * (0.1 + 0.03 * breath);
    // happy: a little side-to-side wiggle that dies away
    const wig = happyAge < 1.8 ? Math.exp(-happyAge * 2.2) * Math.sin(happyAge * Math.PI * 2 * 3.2) * smooth(0, 0.25, happyAge) : 0;
    tiltT += 0.1 * wig;
    if (J.spin > 0) { yawT *= 0.2; pitchT *= 0.2; }

    const yaw = sp.yaw.step(dt, clamp(yawT, -0.45, 0.45));
    const pitch = sp.pitch.step(dt, clamp(pitchT, -0.3, 0.3));
    const tilt = sp.tilt.step(dt, tiltT);

    // squash: breathing when sleepy, a perk-up when curious, a bob when happy (spring adds the overshoot)
    let sqT = 1 + drowsy * 0.012 * breath + asleep * 0.012 * breath + curious * 0.025;
    if (happyAge < 1.8) sqT += 0.035 * Math.exp(-happyAge * 2.5) * Math.sin(happyAge * Math.PI * 2 * 2.4);
    const squash = clamp(sp.squash.step(dt, sqT), 0.85, 1.12);

    /* pitch on the mesh, about the middle of the bell */
    jellyMesh.rotation.x = pitch;
    jellyMesh.position.set(0, PIVOT_Y * (1 - Math.cos(pitch)), -PIVOT_Y * Math.sin(pitch));
    // without a shared vertex shader, move each patch with its feature's centre
    if (!sharesDeform && opts.deformPoint) for (const g of glued) g.mesh.position.copy(opts.deformPoint(g.rest, tmp)).sub(g.rest);

    /* blinking */
    blink.next -= dt;
    if (blink.next <= 0) {
      const r = Math.random();
      if (asleep > 0.6) startBlink('slow');
      else startBlink(drowsy > 0.5 ? 'slow' : r < 0.16 ? 'double' : 'normal');
      blink.next = asleep > 0.6 ? rand(6, 10) : drowsy > 0.5 ? rand(3.5, 7) : Math.exp(rand(Math.log(2), Math.log(6))) * (1 - 0.3 * (J.excite ?? 0));
    }
    const b = blinkValue(dt);
    // resting lid height: drowsy eyes droop; looking down lowers the lids a touch; asleep: closed with
    // a slow breathing flutter
    const lookDown = Math.max(0, pitch) * 0.6;
    // crouching before a jump: a brief determined squint
    crouchT += dt;
    const squint = crouchT < 0.45 ? 0.22 * Math.sin(Math.PI * crouchT / 0.45) : 0;
    const lidRest = sp.lidBase.step(dt, clamp(drowsy * 0.32 + asleep * 0.75 + lookDown + squint - curious * 0.04, 0, 1));
    const lid = clamp(Math.max(lidRest + asleep * 0.04 * breath, b, hap), 0, 1);
    const low = smooth(0.62, 1.0, lid);
    // closed line: a soft U when blinking or asleep, morphing into ^ when happy
    const h = clamp(hap, 0, 1);
    for (const U of lids) {
      U.uFLid.value = lid; U.uFLow.value = low;
      U.uFLine.value.set(-0.28 + 0.62 * h, 0.3 - 1.0 * h);
      U.uFInkW.value = 0.085 + 0.03 * h;
    }
    // sleepy mouth: lips close as it gets drowsy (a soft closed smile), a tiny breathing "o" asleep;
    // anything that wakes it opens the grin again quickly
    const shutT = clamp(smooth(0.25, 0.75, drowsy) * (1 - smooth(0.05, 0.4, hap)) * (1 - curious), 0, 1);
    mouthShut = damp(mouthShut, shutT, shutT > mouthShut ? 1.6 : 7, dt);
    mouthO = damp(mouthO, smooth(0.5, 1, asleep) * (mouthShut > 0.9 ? 1 : 0), 1.2, dt);
    mouthU.uFShut.value = mouthShut; mouthU.uFO.value = mouthO;
    mouthU.uFOs.value = 1 + 0.12 * breath;
    const blush = clamp(0.08 + 0.55 * hap + 0.25 * curious + 0.12 * Math.exp(-startleT * 2), 0, 1);
    for (const U of blushes) U.uFBlush.value = damp(U.uFBlush.value, blush, 4, dt);

    return { yaw, tilt, squash };
  }

  return { update };
}
