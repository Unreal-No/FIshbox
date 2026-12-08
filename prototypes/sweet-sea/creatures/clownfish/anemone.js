// anemone.js: the candy clownfish's home, a sweet sea anemone. A ribbed pastel-mint sundae cup
// with a scalloped cream rim, a lumpy whipped-cream mound, and a crown of sugar-coated gummy
// tentacles with round bubble tips (pink and lilac, two-tone like gummy worms).
// The tentacles are one mesh rebuilt on the CPU every frame: each sways on its own soft spring, is
// pushed aside by the fish (they part when it dives in and drape around it when it settles), and
// shivers when the fish nuzzles in. Local frame: base at y=0, cup up to y≈0.38, cream top y≈0.6.
//
// makeAnemone() → { group, squash, seat: Vector3 (fish centre when home, local), bump(a), part(a),
//                   nuzzle(a), update(dt, { time, fishLocal: Vector3|null, hug (0..1), sleep (0..1) }) }
import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const SEAT = new THREE.Vector3(0, 0.74, 0.02);
const FISH_R = new THREE.Vector3(0.42, 0.28, 0.36); // the fish as an ellipsoid (local units at size 1)

/* ---------- cup ---------- */
function buildCup() {
  const prof = [[0.001, 0], [0.24, 0], [0.275, 0.012], [0.29, 0.04], [0.36, 0.2], [0.43, 0.34], [0.455, 0.385]];
  const NS = 72, NP = prof.length;
  const pos = [], col = [], idx = [];
  const mint = new THREE.Color('#93dcc8'), deep = new THREE.Color('#5fbfa8'), c = new THREE.Color();
  for (let j = 0; j < NP; j++) for (let i = 0; i <= NS; i++) {
    const a = i / NS * Math.PI * 2, [r0, y] = prof[j];
    const rib = 0.5 + 0.5 * Math.cos(a * 18);
    const r = r0 * (1 + 0.035 * rib * smooth(0.02, 0.1, y));
    pos.push(r * Math.cos(a), y, r * Math.sin(a));
    c.copy(deep).lerp(mint, 0.35 + 0.65 * rib);
    c.lerp(new THREE.Color('#d9f5ec'), smooth(0.25, 0.38, y) * 0.4);
    col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < NP - 1; j++) for (let i = 0; i < NS; i++) {
    const a = j * (NS + 1) + i, b = a + NS + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // scalloped cream rim (a fat wavy torus)
  const rim = new THREE.TorusGeometry(1, 1, 8, 72);
  const rp = rim.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    // torus in the XY plane: re-wrap it around Y with a scalloped minor radius
    const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
    const a = Math.atan2(y, x), rr = Math.hypot(x, y) - 1; // rr, z: the minor circle
    const minor = 0.032 * (1 + 0.25 * Math.cos(a * 12));
    const R = 0.45;
    rp.setXYZ(i, (R + rr * minor) * Math.cos(a), 0.39 + z * minor * 1.1, (R + rr * minor) * Math.sin(a));
  }
  rim.computeVertexNormals();
  const rc = new Float32Array(rp.count * 3); const cr = new THREE.Color('#fff6ec');
  for (let i = 0; i < rp.count; i++) cr.toArray(rc, i * 3);
  rim.setAttribute('color', new THREE.BufferAttribute(rc, 3));
  return [g, rim];
}

/* ---------- whipped cream mound ---------- */
function buildCream() {
  const NA = 64, NE = 16;
  const pos = [], col = [], idx = [];
  const base = new THREE.Color('#fffaf3'), deep = new THREE.Color('#efe2d2'), c = new THREE.Color();
  for (let j = 0; j <= NE; j++) for (let i = 0; i <= NA; i++) {
    const e = j / NE, a = i / NA * Math.PI * 2;
    const el = e * Math.PI / 2;
    // a soft dome with spiralling piped ridges
    const ridge = 0.5 + 0.5 * Math.cos(a * 7 + e * 5.5);
    const r = 0.44 * Math.cos(el) * (1 + 0.05 * ridge * (1 - e));
    const y = 0.36 + 0.24 * Math.sin(el) + 0.015 * ridge * Math.sin(el * 2);
    pos.push(r * Math.cos(a), y, r * Math.sin(a));
    c.copy(base).lerp(deep, (1 - ridge) * 0.45 * (1 - e * 0.6));
    col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < NE; j++) for (let i = 0; i < NA; i++) {
    const a = j * (NA + 1) + i, b = a + NA + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const creamTop = (r) => 0.36 + 0.24 * Math.sqrt(Math.max(0, 1 - (r / 0.44) ** 2));

/* ---------- shadow ---------- */
function shadowMesh(w, d) {
  const c = document.createElement('canvas'); c.width = 256; c.height = Math.round(256 * d / w);
  const g = c.getContext('2d');
  const blob = (cx, cy, rx, ry, a, rgb) => {
    g.save(); g.translate(cx, cy); g.scale(1, ry / rx);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    for (let i = 0; i <= 12; i++) { const x = i / 12; gr.addColorStop(x, `rgba(${rgb},${(a * Math.exp(-x * x / 0.3) * (1 - x ** 4)).toFixed(4)})`); }
    g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
  };
  const u = c.width / w;
  blob(c.width / 2 + 0.12 * u, c.height / 2 - 0.08 * u, 0.85 * u, 0.7 * u, 0.22, '28,36,78');
  blob(c.width / 2 + 0.02 * u, c.height / 2, 0.42 * u, 0.36 * u, 0.5, '16,20,48');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.raycast = () => {}; m.renderOrder = -1; m.position.y = 0.004;
  return m;
}

/* ---------- tentacles ---------- */
const NS = 14, NR = 12; // rings per tentacle, sides per ring
const PALS = [
  ['#ffb0cc', '#ff6fa6'], // pink → strawberry tip
  ['#cdb4ff', '#9b7aff'], // lilac → grape tip
  ['#ffbfa8', '#ff8199'], // peach → rose tip
];
function makeTentacles() {
  const R = rng(11);
  const T = [];
  const ring = (n, rad, a0, len) => { for (let i = 0; i < n; i++) T.push({ a: a0 + (i + (R() - 0.5) * 0.4) / n * Math.PI * 2, r: rad * (0.92 + R() * 0.12), len: len * (0.85 + R() * 0.3) }); };
  ring(14, 0.37, 0.1, 0.5);
  ring(9, 0.22, 0.5, 0.56);
  ring(3, 0.08, 1.2, 0.5);
  // keep the middle-front open: the fish's face looks out over the front tentacles
  for (let i = T.length - 1; i >= 0; i--) if (T[i].r < 0.3 && Math.sin(T[i].a) > -0.1) T.splice(i, 1);
  T.forEach((t, i) => {
    t.root = new THREE.Vector3(t.r * Math.cos(t.a), 0, t.r * Math.sin(t.a));
    t.root.y = creamTop(t.r) - 0.03;
    // outward and up; tentacles at the front (toward the viewer) are a little shorter and lean out
    // so the fish's face stays in view
    const out = 0.25 + 1.0 * (t.r / 0.37);
    t.dir = new THREE.Vector3(Math.cos(t.a) * out, 1, Math.sin(t.a) * out * 0.9).normalize();
    const front = smooth(0.05, 0.3, t.root.z);
    t.front = front;
    t.len *= 1 - 0.4 * front;
    t.dir.z += 0.8 * front; t.dir.y -= 0.25 * front; t.dir.normalize();
    t.side = new THREE.Vector3(0, 1, 0).cross(t.dir).normalize();
    if (t.side.lengthSq() < 0.5) t.side.set(1, 0, 0);
    t.fwd = t.dir.clone().cross(t.side).normalize();
    t.lean = new THREE.Vector2(); t.leanV = new THREE.Vector2(); // spring: bend along side / fwd
    t.ph = R() * 6.28; t.fq = 0.55 + R() * 0.35;
    t.rad = 0.05 + R() * 0.012;
    t.pal = PALS[(i * 7) % 3 === 2 ? 2 : i % 2];
    t.push = new THREE.Vector3();
  });
  const per = NS * NR + 1;
  const pos = new Float32Array(T.length * per * 3), col = new Float32Array(pos.length), idx = [];
  const c = new THREE.Color(), a = new THREE.Color(), b = new THREE.Color();
  T.forEach((t, k) => {
    const o = k * per;
    a.set(t.pal[0]); b.set(t.pal[1]);
    for (let s = 0; s < NS; s++) for (let j = 0; j < NR; j++) {
      const u = uOf(s);
      c.copy(a).lerp(b, smooth(0.45, 0.85, u));
      c.toArray(col, (o + s * NR + j) * 3);
      if (s < NS - 1) {
        const j2 = (j + 1) % NR, p0 = o + s * NR + j, p1 = o + s * NR + j2;
        idx.push(p0, p1, p0 + NR, p1, p1 + NR, p0 + NR);
      }
    }
    b.toArray(col, (o + NS * NR) * 3);
    const tip = o + NS * NR;
    for (let j = 0; j < NR; j++) idx.push(o + (NS - 1) * NR + j, o + (NS - 1) * NR + (j + 1) % NR, tip);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  return { T, g, per };
}
// radius along a tentacle (u 0 root .. 1 tip): slim stalk, then a round bubble tip
function radiusAt(u, r0) {
  // a soft gummy finger: a slight swell toward the tip, then a round end
  const e = 0.86;
  const r = r0 * (1 - 0.12 * u + 0.14 * smooth(0.45, 0.8, u));
  if (u <= e) return r;
  const k = (u - e) / (1 - e);
  return r * Math.sqrt(Math.max(0, 1 - k * k));
}
const uOf = (s) => Math.sin((s / (NS - 1)) * Math.PI / 2); // rings bunch up toward the round tip

function gummyMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, clearcoat: 0.25, clearcoatRoughness: 0.5, sheen: 0.25, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.4, envMapIntensity: 0.6 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vObj;
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // sugar coating: tiny round crystals (a soft dot at a jittered point in each cell, not square cells)
        vec3 sp = vObj * 90.0, cell = floor(sp);
        float h = hash3(cell);
        vec3 jit = vec3(hash3(cell + 1.7), hash3(cell + 3.1), hash3(cell + 5.3)) * 0.5 + 0.25;
        float dot1 = (1.0 - smoothstep(0.12, 0.3, length(fract(sp) - jit))) * step(0.9, h);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.98, 0.97), dot1 * 0.55);
        float sugarSpark = dot1;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.04 + vec3(0.18) * sugarSpark;');
  };
  return m;
}

export function makeAnemone() {
  const group = new THREE.Group();
  const body = new THREE.Group(); // squashes; the shadow does not
  group.add(body, shadowMesh(2.2, 1.7));
  const [cupG, rimG] = buildCup();
  const soft = (o) => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, sheen: 0.3, sheenColor: new THREE.Color('#ffffff'), envMapIntensity: 0.6, ...o });
  const cup = new THREE.Mesh(cupG, soft({ clearcoat: 0.3, clearcoatRoughness: 0.4 }));
  const rim = new THREE.Mesh(rimG, soft({ roughness: 0.55 }));
  const cream = new THREE.Mesh(buildCream(), soft({ roughness: 0.55, emissive: '#f6efe4', emissiveIntensity: 0.05 }));
  body.add(cup, rim, cream);
  const { T, g: tg, per } = makeTentacles();
  const tent = new THREE.Mesh(tg, gummyMaterial());
  tent.frustumCulled = false;
  body.add(tent);
  for (const o of [cup, rim, cream]) o.userData.pickable = true;
  tent.raycast = () => {};

  const sp = { s: 1, v: 0 };
  let partAmt = 0, nuzzleAmt = 0;
  const P = new THREE.Vector3(), d = new THREE.Vector3(), rel = new THREE.Vector3(), side = new THREE.Vector3(), nrm = new THREE.Vector3(), tan = new THREE.Vector3(), prev = new THREE.Vector3();
  const pts = Array.from({ length: NS }, () => new THREE.Vector3());
  const pos = tg.attributes.position.array;

  const api = {
    group, squash: 1, seat: SEAT,
    bump(a) { sp.v -= a * 0.8; for (const t of T) { t.leanV.x += (Math.random() - 0.5) * a * 1.4; t.leanV.y += (Math.random() - 0.3) * a * 1.2; } },
    part(a) { partAmt = Math.max(partAmt, a); },
    nuzzle(a) { nuzzleAmt = Math.max(nuzzleAmt, a); },
    update(dt, { time, fishLocal = null, hug = 0, sleep = 0 }) {
      // cup squash spring
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        const W = 2 * Math.PI * 2.2;
        sp.v += (-(sp.s - 1) * W * W - sp.v * 2 * 0.35 * W) * h; sp.s += sp.v * h;
      }
      sp.s = clamp(sp.s, 0.8, 1.15); api.squash = sp.s;
      const sd = 1 / Math.sqrt(sp.s); body.scale.set(sd, sp.s, sd);
      partAmt *= Math.exp(-dt * 1.6); nuzzleAmt *= Math.exp(-dt * 2.2);

      for (let k = 0; k < T.length; k++) {
        const t = T[k];
        // sway: slow currents + a gentle personal wobble; calmer while the fish sleeps
        const calm = 1 - 0.5 * sleep;
        const swX = calm * (0.16 * Math.sin(time * t.fq + t.ph) + 0.08 * Math.sin(time * 0.37 + t.root.x * 3));
        const swY = calm * (0.12 * Math.sin(time * t.fq * 0.8 + t.ph * 1.7) + 0.06 * Math.sin(time * 0.29 + t.root.z * 3));
        let tx = swX, ty = swY;
        // nuzzle: tentacles near the fish shiver; part: all splay outward
        if (fishLocal) {
          const dd = t.root.distanceTo(fishLocal);
          const near = smooth(0.85, 0.2, dd);
          tx += nuzzleAmt * near * 0.35 * Math.sin(time * 17 + t.ph);
          // hug: lean in over the settled fish
          if (hug > 0 && t.front < 0.5) {
            rel.copy(fishLocal).sub(t.root).addScaledVector(t.dir, -t.len * 0.6);
            tx += hug * near * 0.5 * rel.dot(t.side);
            ty += hug * near * 0.6 * rel.dot(t.fwd);
          }
        }
        ty -= partAmt * 0.6; // splay outward (fwd points back toward the centre-up side)
        t.leanV.x += ((tx - t.lean.x) * 26 - t.leanV.x * 3.2) * dt;
        t.leanV.y += ((ty - t.lean.y) * 26 - t.leanV.y * 3.2) * dt;
        t.lean.addScaledVector(t.leanV, dt);

        // centre line
        const L = t.len;
        for (let s = 0; s < NS; s++) {
          const u = uOf(s), uu = u * u;
          P.copy(t.root).addScaledVector(t.dir, L * u * (1 - 0.12 * uu));
          P.addScaledVector(t.side, L * t.lean.x * uu).addScaledVector(t.fwd, L * t.lean.y * uu);
          // a little natural curl outward-and-down at the tip
          P.y -= L * 0.08 * uu * u;
          // push out of the fish (an ellipsoid), more toward the tips
          if (fishLocal && u > 0.15) {
            d.copy(P).sub(fishLocal).divide(FISH_R);
            const q = d.length();
            const reach = 1.12;
            if (q < reach) {
              d.normalize().multiply(FISH_R);
              P.addScaledVector(d, (reach - q) * smooth(0.15, 0.6, u));
            }
          }
          pts[s].copy(P);
        }
        // rings
        const o = k * per;
        for (let s = 0; s < NS; s++) {
          const u = uOf(s);
          if (s < NS - 1) tan.subVectors(pts[s + 1], pts[s]); else tan.subVectors(pts[s], pts[s - 1]);
          tan.normalize();
          side.copy(t.side).addScaledVector(tan, -t.side.dot(tan)).normalize();
          nrm.crossVectors(tan, side);
          const r = radiusAt(Math.min(u, 0.99), t.rad);
          for (let j = 0; j < NR; j++) {
            const a = j / NR * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
            const i3 = (o + s * NR + j) * 3;
            pos[i3] = pts[s].x + (side.x * ca + nrm.x * sa) * r;
            pos[i3 + 1] = pts[s].y + (side.y * ca + nrm.y * sa) * r;
            pos[i3 + 2] = pts[s].z + (side.z * ca + nrm.z * sa) * r;
          }
        }
        prev.copy(pts[NS - 1]).addScaledVector(tan, radiusAt(0.99, t.rad) * 0.5);
        prev.toArray(pos, (o + NS * NR) * 3);
      }
      tg.attributes.position.needsUpdate = true;
      tg.computeVertexNormals();
    },
  };
  return api;
}
