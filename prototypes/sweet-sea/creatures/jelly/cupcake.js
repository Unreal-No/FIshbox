// cupcake.js: the jelly's home (owner: scene agent).
// Cupcake local frame: base at y=0, cup wrapper up to y≈0.55 (lip radius ≈0.535), the GLB's frosting
// was cut at y≈0.64 (radius ≈0.48). The hole is covered by a procedural piped swirl: a star-tip
// cross-section swept along a rising, tightening spiral that tops out at y≈0.84, with pastel
// sprinkles and sugar pearls. The jelly's origin sits at y=SEAT when home.
//
// API
//   makeCupcake(cupMesh) → { group, squash, bump(amount), update(dt, opts) }
//     squash   1 = rest; main.js scales the seat height by it (dips slightly to ~0.99 under the jelly).
//     bump(a)  a push from the jelly (1.2 landing, 1.6 launch, 2 click): body squash + the swirl tip
//              presses down and sways, then settles (springy, not rubbery).
//     update(dt, { jellyHome, time, jellyPos? })
//       jellyPos (optional, NEW): the jelly's world position (THREE.Vector3). When given, a faint soft
//       floor shadow follows the jelly while it swims low over the taskbar, fading with height and
//       hidden while it is home. Omit it and nothing changes.
//   SEAT, softMaterial(src) unchanged.
import * as THREE from 'three';

export const SEAT = 0.9;

export function softMaterial(src) {
  const m = new THREE.MeshStandardMaterial({ map: src.map, roughness: 0.55, metalness: 0, envMapIntensity: 0.55 });
  m.emissiveMap = src.map; m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = 0.28;
  return m;
}

/* ---------- small helpers ---------- */
function rng(seed) { // mulberry32: the same sprinkles on every load
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------- the piped swirl ---------- */
// Swirl centre-line and tube radius, t ∈ [0,1] from the tucked-in start at the back to the tip.
const SW = { turns: 2.5, y0: 0.585, R0: 0.398, r0: 0.138, tipY: 0.885, flat: 0.92, ridges: 7, twist: 4.2 };
function swirlFrame(t, out) {
  const u = t * SW.turns; // turns piped so far
  const th = -Math.PI * 0.3 + u * Math.PI * 2; // starts at the back-right, away from the usual view
  const k = Math.max(0, u - 0.72) / (SW.turns - 0.72); // 0 on the full base ring, then climbing inward
  const R = SW.R0 * (1 - 0.03 * Math.min(u, 1)) * Math.pow(1 - k, 0.95);
  const y = SW.y0 - 0.035 * (1 - smooth(0, 0.3, u)) + 0.03 * smooth(0, 1, u) + (SW.tipY - 0.01 - SW.y0 - 0.03) * (1 - Math.pow(1 - k, 1.25));
  let r = SW.r0 * (1 - 0.55 * k) * (0.7 + 0.3 * smooth(0, 0.25, u)); // tucked start, thinner as it climbs
  r *= Math.pow(Math.min(1, (1 - t) / 0.13), 0.6); // pulled-up tip
  out.p.set(R * Math.cos(th), y, R * Math.sin(th));
  out.r = Math.max(0.0015, r); out.th = th;
  return out;
}
// star-tip profile: broad rounded ridges with narrow creases between them
const profile = (phi) => 1 - 0.21 * Math.pow(0.5 + 0.5 * Math.cos(SW.ridges * phi), 2.5);

function buildSwirl() {
  // the path is followed in NS steps (frames: the ridges' roll and the sprinkles' places), the mesh
  // takes every STEP-th of them: NS/STEP rings of NC (7 per ridge) → ≈ 9.9k triangles
  const NS = 200, STEP = 2, NC = 49, NR = NS / STEP;
  const pos = new Float32Array((NR + 1) * NC * 3 + 6), col = new Float32Array(pos.length), idx = [];
  const fr = { p: new THREE.Vector3() }, a = { p: new THREE.Vector3() }, b = { p: new THREE.Vector3() };
  const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), v = new THREE.Vector3();
  const base = new THREE.Color('#f9f4ed'), deep = new THREE.Color('#dccab4'), c = new THREE.Color();
  const frames = []; let tw = 0;
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    swirlFrame(Math.max(0, t - 1e-3), a); swirlFrame(Math.min(1, t + 1e-3), b); swirlFrame(t, fr);
    T.subVectors(b.p, a.p).normalize();
    B.set(0, 1, 0).addScaledVector(T, -T.y).normalize(); // ≈ up, never flips (the path never runs vertical)
    N.crossVectors(T, B).normalize(); if (N.x * Math.cos(fr.th) + N.z * Math.sin(fr.th) < 0) N.negate(); // outward
    if (i) tw += fr.p.distanceTo(frames[i - 1].p) * SW.twist / Math.max(0.6, fr.r / SW.r0); // ridges roll around the tube as it is piped
    const twist = tw;
    frames.push({ p: fr.p.clone(), N: N.clone(), B: B.clone(), T: T.clone(), r: fr.r, t, tw });
    if (i % STEP) continue;
    const ri = i / STEP;
    for (let j = 0; j < NC; j++) {
      const phi = (j / NC) * Math.PI * 2;
      const rr = fr.r * profile(phi + twist);
      v.copy(fr.p).addScaledVector(N, Math.cos(phi) * rr).addScaledVector(B, Math.sin(phi) * rr * SW.flat);
      const k = (ri * NC + j) * 3; pos[k] = v.x; pos[k + 1] = v.y; pos[k + 2] = v.z;
      // soft shading baked in: creases and the underside (resting on the coil below) go warm-deeper
      const crease = Math.pow(0.5 + 0.5 * Math.cos(SW.ridges * (phi + twist)), 1.6);
      const under = smooth(-0.35, -1, Math.sin(phi)) * 0.7;
      c.copy(base).lerp(deep, Math.min(1, crease * 0.55 + under));
      col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
      if (ri < NR) {
        const j2 = (j + 1) % NC, a0 = ri * NC + j, a1 = ri * NC + j2, b0 = a0 + NC, b1 = a1 + NC;
        idx.push(a0, a1, b0, a1, b1, b0); // wound so normals face out
      }
    }
  }
  // round cap at the tucked-in start (it faces the back, mostly hidden)
  const s = frames[0], ci = (NR + 1) * NC;
  v.copy(s.p).addScaledVector(s.T, -s.r * 0.7);
  pos.set([v.x, v.y, v.z], ci * 3); col.set([deep.r, deep.g, deep.b], ci * 3);
  for (let j = 0; j < NC; j++) idx.push(ci, j, (j + 1) % NC);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, (ci + 1) * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, (ci + 1) * 3), 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return { geo, frames, NC };
}

// a point on the swirl surface + its normal (for sprinkles/pearls)
function surfaceAt(frames, t, phi) {
  const f = frames[Math.round(t * (frames.length - 1))];
  const twist = f.tw, rr = f.r * profile(phi + twist);
  const p = f.p.clone().addScaledVector(f.N, Math.cos(phi) * rr).addScaledVector(f.B, Math.sin(phi) * rr * SW.flat);
  const n = f.N.clone().multiplyScalar(Math.cos(phi) * SW.flat).addScaledVector(f.B, Math.sin(phi)).normalize();
  return { p, n, T: f.T };
}

// shared vertex jiggle (body-local): the tip sways (uJig.xz) and presses down/bulges (uJig.y)
const JIG_GLSL = /* glsl */`
uniform vec3 uJig;
vec3 jiggle(vec3 p) {
  float w = clamp((p.y - 0.56) / 0.3, 0.0, 1.0); w = w * w * (3.0 - 2.0 * w);
  p.xz += uJig.xz * w * w;
  p.y -= uJig.y * w * (p.y - 0.56);
  p.xz *= 1.0 + uJig.y * 0.5 * w * (1.0 - 0.6 * w);
  return p;
}`;
function addJiggle(mat, uJig) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uJig = uJig;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + JIG_GLSL).replace('#include <project_vertex>', `
      vec4 mvPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      mvPosition.xyz = jiggle(mvPosition.xyz);
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  return mat;
}

// the GLB's frosting stump ends in a ragged cut above the wrapper: drop the triangles that sit wholly
// above the wrapper lip so the swirl's base ring can cover what is left
function trimCutFrosting(geo, yCut = 0.575) {
  const pos = geo.attributes.position, idx = geo.index;
  if (!idx) return;
  const keep = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
    if (Math.min(pos.getY(a), pos.getY(b), pos.getY(c)) > yCut) continue;
    keep.push(a, b, c);
  }
  geo.setIndex(keep);
}

/* ---------- shadows ---------- */
function gauss(g, cx, cy, rx, ry, a, rgb, sigma = 0.55) {
  g.save(); g.translate(cx, cy); g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (let i = 0; i <= 16; i++) { const x = i / 16; gr.addColorStop(x, `rgba(${rgb},${(a * Math.exp(-x * x / (sigma * sigma)) * (1 - x ** 4)).toFixed(4)})`); }
  g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
}
function shadowMesh(w, d, draw) {
  const c = document.createElement('canvas'); c.width = 256; c.height = Math.round(256 * d / w);
  const g = c.getContext('2d'); draw(g, c.width, c.height);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.raycast = () => {}; m.renderOrder = -1;
  return m;
}

/**
 * @param {THREE.Mesh} cupMesh the cupcake mesh from the GLB
 * @returns {{group, squash: number, bump(amount), update(dt, {jellyHome: bool, time, jellyPos?})}}
 */
export function makeCupcake(cupMesh) {
  const group = new THREE.Group();
  const body = new THREE.Group(); // squashes; the shadows do not
  cupMesh.material = softMaterial(cupMesh.material);
  trimCutFrosting(cupMesh.geometry);
  body.add(cupMesh);

  const uJig = { value: new THREE.Vector3() };
  const creamMat = addJiggle(new THREE.MeshPhysicalMaterial({
    color: '#ffffff', vertexColors: true, roughness: 0.48, envMapIntensity: 0.4,
    sheen: 0.35, sheenColor: new THREE.Color('#fff4e6'), sheenRoughness: 0.6,
    clearcoat: 0.12, clearcoatRoughness: 0.45, emissive: '#f6efe4', emissiveIntensity: 0.02,
  }), uJig);
  const { geo, frames } = buildSwirl();
  const swirl = new THREE.Mesh(geo, creamMat);
  // a low cream dome under the coils so no gap shows between them
  const core = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), addJiggle(new THREE.MeshStandardMaterial({ color: '#efe6da', roughness: 0.7, emissive: '#f6efe4', emissiveIntensity: 0.08 }), uJig));
  core.geometry.scale(0.3, 0.2, 0.3).translate(0, 0.6, 0);
  body.add(swirl, core);

  // sprinkles: little rounded rods lying on the cream (pastels matching the sugar stars)
  const R = rng(7);
  const SPR = ['#ff94b6', '#ffd05e', '#7fe0b0', '#ad96ff', '#ff9fbd', '#8fd8ff'];
  const sprGeo = new THREE.CapsuleGeometry(0.0105, 0.034, 2, 8); // along y
  const nSpr = 28, spr = new THREE.InstancedMesh(sprGeo, addJiggle(new THREE.MeshStandardMaterial({ roughness: 0.38, envMapIntensity: 0.8, emissive: '#ffffff', emissiveIntensity: 0.06 }), uJig), nSpr);
  const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), mtx = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  for (let i = 0, tries = 0; i < nSpr && tries < 500; tries++) {
    const t = 0.04 + Math.pow(R(), 0.8) * 0.86, phi = -0.35 + R() * 2.3; // outer side → top of the tube
    const { p, n, T } = surfaceAt(frames, t, phi);
    if (p.z < -0.15 && R() < 0.7) continue; // mostly where they are seen
    dir.copy(T).applyAxisAngle(n, R() * Math.PI * 2).addScaledVector(n, -0.15).normalize();
    q.setFromUnitVectors(up, dir); q2.setFromAxisAngle(dir, R() * 6.28); q.premultiply(q2);
    mtx.compose(p.addScaledVector(n, 0.006), q, new THREE.Vector3(1, 0.8 + R() * 0.5, 1));
    spr.setMatrixAt(i, mtx); spr.setColorAt(i, new THREE.Color(SPR[i % SPR.length]));
    i++;
  }
  body.add(spr);

  // sugar pearls: one on the peak, a few tucked between coils
  const pearlMat = addJiggle(new THREE.MeshStandardMaterial({ color: '#fff9f4', roughness: 0.16, metalness: 0.1, envMapIntensity: 1.2, emissive: '#fff4fa', emissiveIntensity: 0.1 }), uJig);
  const pearls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 9), pearlMat, 4);
  const tip = frames[frames.length - 1].p;
  pearls.setMatrixAt(0, mtx.compose(new THREE.Vector3(tip.x, tip.y + 0.012, tip.z), q.identity(), new THREE.Vector3(0.026, 0.026, 0.026)));
  [[0.2, 1.3], [0.47, 1.15], [0.66, 1.4]].forEach(([t, phi], i) => {
    const { p, n } = surfaceAt(frames, t, phi);
    pearls.setMatrixAt(i + 1, mtx.compose(p.addScaledVector(n, 0.012), q.identity(), new THREE.Vector3(0.019, 0.019, 0.019)));
  });
  body.add(pearls);
  group.add(body);

  // contact shadow: a tight occlusion core under the base + a broad soft penumbra pushed right/back,
  // away from the key light (upper-left, in front)
  const shadow = shadowMesh(2.4, 1.9, (g, w, h) => {
    const u = w / 2.4; // px per cupcake unit (canvas up = toward the back)
    gauss(g, w / 2 + 0.17 * u, h / 2 - 0.1 * u, 1.05 * u, 0.85 * u, 0.24, '28,36,78', 0.5); // penumbra
    gauss(g, w / 2 + 0.05 * u, h / 2 - 0.02 * u, 0.72 * u, 0.62 * u, 0.42, '22,28,64'); // body
    gauss(g, w / 2 + 0.01 * u, h / 2, 0.46 * u, 0.42 * u, 0.5, '16,20,48', 0.72); // contact
  });
  shadow.position.y = 0.004;
  group.add(shadow);
  // the jelly's own faint floor shadow (only with update({jellyPos}))
  const jShadow = shadowMesh(1, 1, (g, w, h) => gauss(g, w / 2, h / 2, w / 2, h / 2, 0.6, '24,32,70', 0.5));
  jShadow.position.y = 0.003; jShadow.visible = false; jShadow.material.opacity = 0;
  group.add(jShadow);

  // springs: body squash (≈2 Hz, ζ≈0.38), swirl tip press (≈3.2 Hz) and sway (≈2.9/3.4 Hz, ζ≈0.22)
  const sp = { s: 1, v: 0, press: 0, pv: 0, x: 0, xv: 0, z: 0, zv: 0, home: 0 };
  const W = 2 * Math.PI * 2.0, WP = 2 * Math.PI * 3.2, WX = 2 * Math.PI * 2.9, WZ = 2 * Math.PI * 3.4;
  const tmp = new THREE.Vector3();
  const api = {
    group, squash: 1,
    get v() { return sp.v; }, set v(x) { sp.v = x; },
    bump(amount) {
      sp.v -= amount * 0.85;
      sp.pv += amount * 1.6;
      const a = Math.random() * Math.PI * 2, k = 0.35 * amount;
      sp.xv += Math.cos(a) * k; sp.zv += Math.sin(a) * k * 0.6;
    },
    update(dt, { jellyHome = false, jellyPos } = {}) {
      sp.home += ((jellyHome ? 1 : 0) - sp.home) * Math.min(1, dt * 3);
      const rest = 1 - 0.012 * sp.home; // the cream gives a little under the jelly's weight
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        const acc = -(sp.s - rest) * W * W - sp.v * 2 * 0.38 * W;
        sp.v += acc * h; sp.s += sp.v * h;
        // the tip lags the body: body acceleration drives the press, so it follows through
        sp.pv += (-sp.press * WP * WP - sp.pv * 2 * 0.24 * WP - acc * 0.5) * h; sp.press += sp.pv * h;
        sp.xv += (-sp.x * WX * WX - sp.xv * 2 * 0.22 * WX) * h; sp.x += sp.xv * h;
        sp.zv += (-sp.z * WZ * WZ - sp.zv * 2 * 0.22 * WZ) * h; sp.z += sp.zv * h;
      }
      sp.s = THREE.MathUtils.clamp(sp.s, 0.78, 1.15);
      sp.press = THREE.MathUtils.clamp(sp.press, -0.12, 0.2);
      api.squash = sp.s;
      const side = 1 / Math.sqrt(sp.s);
      body.scale.set(side, sp.s, side);
      uJig.value.set(THREE.MathUtils.clamp(sp.x, -0.05, 0.05), sp.press, THREE.MathUtils.clamp(sp.z, -0.05, 0.05));
      // the shadow spreads and darkens a touch as the cake squashes
      const spread = 1 + (side - 1) * 1.4;
      shadow.scale.set(spread, 1, spread);
      shadow.material.opacity = Math.min(1, 1 + (1 - sp.s) * 1.5);

      if (jellyPos) {
        group.updateMatrixWorld();
        const l = group.worldToLocal(tmp.copy(jellyPos)); // cupcake units, floor at y=0
        const hgt = Math.max(0, l.y - 0.3);
        const op = 0.3 * Math.pow(Math.max(0, 1 - hgt / 2.6), 2) * (1 - sp.home);
        jShadow.material.opacity += (op - jShadow.material.opacity) * Math.min(1, dt * 8);
        jShadow.visible = jShadow.material.opacity > 0.004;
        const sc = 0.75 * (1 + hgt * 0.45);
        jShadow.scale.set(sc, sc * 0.8, 1);
        jShadow.position.set(l.x + 0.12 * hgt + 0.04, 0.003, l.z - 0.05);
      }
    },
  };
  return api;
}
