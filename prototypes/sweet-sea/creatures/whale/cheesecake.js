// cheesecake.js: the whale's home, a whole blueberry cheesecake on a footed cake stand (procedural),
// with one slice already gone so its layers show: golden graham crust, thick creamy filling and a
// glossy blueberry-compote top that drips down the sides, crowned with fresh blueberries. The whale
// naps belly-down across the top.
// Frame: the group's origin is the bottom centre on the taskbar; x along the screen, z to the viewer.
//
// makeCheesecake() → { group, seatFrame(out: Matrix4), bump(a), update(dt, {home, time}) }
import * as THREE from 'three';
import { pastel } from './material.js';

const PLATE_Y = 0.205, R = 0.47, CRUST = 0.065, H = 0.27, TOP_Y = PLATE_Y + H;
const GAP_C = 0.95, GAP_W = 0.7; // the missing slice: centre angle (from +z toward +x) and width; one neat slice, turned toward the front-right so the cake still reads whole
export const SEAT_Y = TOP_Y + 0.01;

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function noise1(x, seed) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash3(i, seed, 7) * (1 - u) + hash3(i + 1, seed, 7) * u; }

const COL = {
  crust: new THREE.Color('#cf8c45'), crustHi: new THREE.Color('#e5ad68'), crumb: new THREE.Color('#a8682f'),
  cream: new THREE.Color('#fff4de'), creamSide: new THREE.Color('#fbe6c3'), baked: new THREE.Color('#f0cf98'),
  jam: new THREE.Color('#55309f'), jamHi: new THREE.Color('#7d52cc'), jamDeep: new THREE.Color('#3b1f7c'),
};

/* ---------- the cake: one vertex-coloured mesh (side, top, the two cut faces) ---------- */
function buildCake() {
  const pos = [], col = [], idx = [];
  const c = new THREE.Color();
  const a0 = GAP_C + GAP_W / 2, a1 = GAP_C - GAP_W / 2 + Math.PI * 2;
  const NA = 120; // fine enough that the compote's drip line stays a smooth wavy edge
  // the drip line: how far the compote runs down the side at each angle
  const drip = (a) => {
    const n = noise1(a * 5.5, 3), n2 = noise1(a * 13, 9);
    return 0.025 + 0.085 * Math.pow(n, 2.5) + 0.02 * n2 * n;
  };
  // side + top as a grid over (angle, profile u): u 0..1 climbs the side, rounds the top edge, crosses
  // the top. The rows bend per column so that one row runs exactly along the compote's drip line: the
  // edge is then a smooth wavy bead instead of a stair-stepped colour threshold.
  const N_CRUST = 4, N_CREAM = 6, N_JAM = 9;
  const profile = (a) => {
    const out = [], dY = TOP_Y - drip(a);
    for (let k = 0; k <= N_CRUST; k++) out.push({ r: R, y: PLATE_Y + CRUST * (k / N_CRUST), m: 0 });
    for (let k = 1; k <= N_CREAM; k++) out.push({ r: R, y: PLATE_Y + CRUST + (dY - 0.002 - PLATE_Y - CRUST) * (k / N_CREAM), m: 1 });
    for (let k = 0; k <= N_JAM; k++) out.push({ r: R, y: dY + (TOP_Y - 0.03 - dY) * (k / N_JAM), m: 2, d: (k / N_JAM) * (TOP_Y - 0.03 - dY) });
    for (let k = 1; k <= 6; k++) { const t = (k / 6) * Math.PI / 2; out.push({ r: R - 0.03 + 0.03 * Math.cos(t), y: TOP_Y - 0.03 + 0.03 * Math.sin(t), m: 3 }); }
    for (let k = 1; k <= 10; k++) out.push({ r: (R - 0.03) * (1 - k / 10), y: TOP_Y + 0.004 * Math.sin((k / 10) * Math.PI), m: 3 });
    return out;
  };
  const NP = profile(0).length;
  const colorAt = (r, y, a, out, m, d) => {
    const yy = y - PLATE_Y;
    if (m >= 2) {
      const shine = noise1(a * 30 + r * 50, 3);
      out.copy(COL.jam).lerp(COL.jamHi, 0.3 * shine).lerp(COL.jamDeep, 0.25 * sstep(0.3, 0.0, r));
      // a slightly deeper rim where the drip ends, so the edge reads as a glossy bead, not a cut-out
      if (m === 2) out.lerp(COL.jamDeep, 0.35 * (1 - sstep(0.0, 0.016, d)));
    } else if (m === 0) {
      const n = hash3(Math.floor(a * 60), Math.floor(yy * 160), 1);
      out.copy(COL.crust).lerp(COL.crustHi, 0.5 * n).lerp(COL.crumb, n > 0.86 ? 0.6 : 0);
    } else out.copy(COL.creamSide).lerp(COL.baked, 0.5 * sstep(H - 0.1, H - 0.02, yy) + 0.35 * sstep(CRUST + 0.03, CRUST, yy));
  };
  for (let i = 0; i <= NA; i++) {
    const a = a0 + (a1 - a0) * (i / NA), sa = Math.sin(a), ca = Math.cos(a);
    const prof = profile(a);
    for (let k = 0; k < NP; k++) {
      const { r, y, m, d } = prof[k];
      const onTop = m === 3;
      colorAt(r, y, a, c, m, d);
      // the compote stands a hair proud of the side, its drip edge rounding off into a bead
      const rr = r + (m === 2 ? 0.0045 + 0.0025 * sstep(0.0, 0.01, d) : 0) + (onTop ? 0 : 0.003 * Math.sin(a * 23 + y * 40));
      const yj = y + (onTop ? 0.012 : 0);
      pos.push(rr * sa, yj, rr * ca);
      col.push(c.r, c.g, c.b);
      if (i < NA && k < NP - 1) { const p = i * NP + k, q = p + NP; idx.push(p, q, p + 1, p + 1, q, q + 1); }
    }
  }
  // the two cut faces: the layered cross-section (crust / cream / compote)
  const face = (a, flip) => {
    const sa = Math.sin(a), ca = Math.cos(a);
    const NR = 26, NY = 34, base = pos.length / 3;
    const ys = [];
    for (let k = 0; k <= NY; k++) ys.push(PLATE_Y + (H + 0.012) * (k / NY));
    for (let j = 0; j <= NR; j++) {
      const r = (R - 0.002) * (j / NR);
      for (let k = 0; k <= NY; k++) {
        const y = ys[k], yy = y - PLATE_Y;
        pos.push(r * sa, y, r * ca);
        if (yy > H - 0.016) c.copy(COL.jam).lerp(COL.jamHi, 0.3 * sstep(H + 0.012, H - 0.016, yy));
        else if (yy < CRUST) { const n = hash3(Math.floor(r * 90), Math.floor(yy * 200), 5); c.copy(COL.crust).lerp(COL.crustHi, 0.6 * n).lerp(COL.crumb, n > 0.8 ? 0.7 : 0); }
        else {
          // the creamy filling: a velvety vanilla gradient (warmer and denser by the crust, lighter up top),
          // a golden baked skin round the outside, a few vanilla-bean flecks and a faint blueberry ripple
          const v = (yy - CRUST) / (H - CRUST);
          c.copy(COL.creamSide).lerp(COL.cream, sstep(0.0, 0.7, v));
          c.lerp(COL.baked, 0.7 * sstep(R - 0.05, R, r) + 0.45 * sstep(CRUST + 0.03, CRUST, yy) + 0.25 * sstep(H - 0.05, H - 0.016, yy));
          const rip = Math.exp(-(((yy - (H - 0.07) - 0.012 * Math.sin(r * 26 + a * 3)) / 0.007) ** 2)) * sstep(0.04, 0.12, r) * sstep(R - 0.04, R - 0.12, r);
          c.lerp(COL.jamHi, 0.22 * rip);
          if (hash3(Math.floor(r * 140), Math.floor(yy * 260), 11) > 0.93) c.lerp(COL.baked, 0.35);
        }
        col.push(c.r, c.g, c.b);
        if (j < NR && k < NY) { const p = base + j * (NY + 1) + k, q = p + NY + 1; if (flip) idx.push(p, q, p + 1, p + 1, q, q + 1); else idx.push(p, p + 1, q, q, p + 1, q + 1); }
      }
    }
  };
  face(a0, false); face(a1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ---------- the cake stand ---------- */
function buildStand() {
  const pts = [
    [0, 0], [0.24, 0], [0.255, 0.012], [0.24, 0.028], [0.12, 0.045], [0.065, 0.08], [0.055, 0.13], [0.07, 0.16],
    [0.2, 0.172], [0.5, 0.178], [0.6, 0.184], [0.625, 0.196], [0.615, 0.21], [0.58, 0.207], [0.3, PLATE_Y], [0, PLATE_Y],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(30), 40);
  g.computeVertexNormals();
  return g;
}

/* ---------- blueberries on top ---------- */
function berryGeo() {
  const g = new THREE.SphereGeometry(1, 12, 8);
  const P = g.attributes.position, col = new Float32Array(P.count * 3);
  const blue = new THREE.Color('#2c2d86'), bloom = new THREE.Color('#6d74c4'), dark = new THREE.Color('#1a1448'), c = new THREE.Color();
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const top = sstep(0.6, 0.95, y), ang = Math.atan2(z, x), star = Math.pow(Math.abs(Math.cos(ang * 2.5)), 6);
    const rr = 1 - 0.2 * sstep(0.82, 1, y) + 0.1 * top * star;
    P.setXYZ(i, x * rr, y * 0.88 * rr, z * rr);
    c.copy(blue).lerp(bloom, 0.18 + 0.22 * hash3(Math.floor(x * 9) + 20, Math.floor(y * 9) + 20, Math.floor(z * 9) + 20)).lerp(dark, 0.85 * top * (0.4 + 0.6 * star));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
function buildBerries() {
  const spots = [];
  // a ring of berries round the rim (not over the missing slice), a few tumbled on the plate by the gap
  for (let i = 0; i < 13; i++) {
    const a = GAP_C + GAP_W / 2 + 0.2 + (Math.PI * 2 - GAP_W - 0.4) * (i / 12);
    const r = R - 0.045 + 0.012 * Math.sin(i * 2.1);
    spots.push([Math.sin(a) * r, TOP_Y + 0.045, Math.cos(a) * r, 0.04 + 0.006 * Math.sin(i * 1.7), i]);
  }
  const ag = GAP_C;
  spots.push([Math.sin(ag) * 0.44, PLATE_Y + 0.036, Math.cos(ag) * 0.44, 0.04, 20]);
  spots.push([Math.sin(ag + 0.2) * 0.53, PLATE_Y + 0.034, Math.cos(ag + 0.2) * 0.53, 0.038, 21]);
  const mat = pastel(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3, envMapIntensity: 0.6 }), { glow: 0.08, knee: 0.7, sat: 1.25, key: 'berries' });
  const mesh = new THREE.InstancedMesh(berryGeo(), mat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  spots.forEach(([x, y, z, r, k], i) => {
    e.set(0.3 * Math.sin(k * 3.1), k * 1.3, 0.3 * Math.cos(k * 2.3)); q.setFromEuler(e);
    m.compose(p.set(x, y, z), q, s.setScalar(r)); mesh.setMatrixAt(i, m);
  });
  mesh.raycast = () => {};
  return mesh;
}

function shadowMesh() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 12; i++) { const x = i / 12; gr.addColorStop(x, `rgba(70,60,110,${(0.3 * Math.exp(-x * x / 0.3) * (1 - x ** 4)).toFixed(3)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.36), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.position.set(0, 0.004, 0.03); m.renderOrder = -1; m.raycast = () => {};
  return m;
}

export function makeCheesecake() {
  const group = new THREE.Group();
  const squashG = new THREE.Group(); // the whole cake squashes a touch on the stand
  group.add(shadowMesh());
  const stand = new THREE.Mesh(buildStand(), pastel(new THREE.MeshPhysicalMaterial({ color: '#ffdfe9', roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.15, envMapIntensity: 0.7 }), { glow: 0.16, key: 'stand' }));
  group.add(stand, squashG);
  const cakeMat = pastel(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffffff'), clearcoat: 0.25, clearcoatRoughness: 0.35, envMapIntensity: 0.55, side: THREE.DoubleSide }), { glow: 0.18, key: 'cake' });
  const cake = new THREE.Mesh(buildCake(), cakeMat);
  squashG.add(cake, buildBerries());
  squashG.position.y = PLATE_Y; // squash about the plate
  for (const ch of squashG.children) ch.position.y -= PLATE_Y;

  const top = new THREE.Object3D(); top.position.set(0, SEAT_Y - PLATE_Y, 0);
  squashG.add(top);

  const sq = { x: 1, v: 0 }, wob = { x: 0, v: 0 };
  function bump(a) { sq.v -= 0.7 * a; wob.v += 1.4 * a * (Math.random() < 0.5 ? -1 : 1); }
  function update(dt, o) {
    const n = Math.ceil(dt / 0.01), h = dt / n;
    const rest = o.home ? 0.985 : 1; // the whale's weight settles the soft cake a touch
    for (let i = 0; i < n; i++) {
      sq.v += (-(sq.x - rest) * 260 - sq.v * 9) * h; sq.x += sq.v * h;
      wob.v += (-wob.x * 170 - wob.v * 7) * h; wob.x += wob.v * h;
    }
    sq.x = THREE.MathUtils.clamp(sq.x, 0.85, 1.12);
    squashG.scale.set(1 + (1 - sq.x) * 0.5, sq.x, 1 + (1 - sq.x) * 0.5);
    squashG.rotation.z = wob.x * 0.035;
  }
  function seatFrame(out) { group.updateMatrixWorld(true); return out.copy(top.matrixWorld); }
  return { group, seatFrame, bump, update };
}
