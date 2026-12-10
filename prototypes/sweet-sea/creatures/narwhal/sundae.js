// sundae.js: the narwhal's home, an ice-cream parlour sundae (procedural): a footed glass coupe with
// three scoops in a row (vanilla bean, strawberry, mint chip), sprinkles, a fan wafer and a cherry.
// The narwhal naps lying along the top of the scoops.
// Frame: the group's origin is the bottom centre on the taskbar; x along the screen, z to the viewer.
//
// makeSundae() → { group, pick, seatFrame(out: Matrix4), bump(a), update(dt, {home, time}) }
//   seatFrame: world matrix on top of the scoops (x along the screen, y up, z to the viewer), scaled
//   bump(a): a push (launch, landing, click): the scoops squash and wobble like soft ice cream
import * as THREE from 'three';
import { pastel } from './material.js';

const FOOT = 0.2, STEM_TOP = 0.13, BOWL_TOP = 0.36, BOWL_R = 0.52;
export const SEAT_Y = 0.66; // top of the scoops, where the narwhal's belly rests

function rng(seed) { // mulberry32
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// cheap smooth 3D value noise
function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let r = 0;
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1;
    r += hash3(xi + dx, yi + dy, zi + dz) * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return r * 2 - 1;
}

/* ---------- the glass coupe ---------- */
function buildCoupe() {
  // outline (radius, height): the foot, the stem, the bowl outside, the rolled rim, the bowl inside
  const pts = [
    [0, 0], [FOOT * 0.97, 0.0], [FOOT, 0.012], [FOOT * 0.92, 0.026], [0.09, 0.045], [0.055, 0.075], [0.05, STEM_TOP - 0.02],
    [0.07, STEM_TOP], [0.2, STEM_TOP + 0.04], [0.34, STEM_TOP + 0.1], [0.45, STEM_TOP + 0.17], [BOWL_R, BOWL_TOP - 0.01],
    [BOWL_R + 0.016, BOWL_TOP + 0.005], [BOWL_R - 0.004, BOWL_TOP + 0.018], [BOWL_R - 0.024, BOWL_TOP + 0.002],
    [0.43, STEM_TOP + 0.175], [0.32, STEM_TOP + 0.105], [0.18, STEM_TOP + 0.06], [0.0, STEM_TOP + 0.045],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(36), 40);
  g.computeVertexNormals();
  return g;
}
function glassMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: '#dff2ff', roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.5, envMapIntensity: 1.2, side: THREE.DoubleSide, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    // glass reads by its edges: clear face-on, frosty-bright where it turns away, a soft pink-aqua tint
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
      vec3 Vv = normalize(vViewPosition);
      float fr = pow(1.0 - clamp(abs(dot(normal, Vv)), 0.0, 1.0), 2.0);
      outgoingLight = mix(outgoingLight * 0.9, vec3(0.93, 0.97, 1.0), 0.55 * fr) + vec3(0.06, 0.08, 0.12) * fr;
      diffuseColor.a = clamp(0.16 + 0.75 * fr, 0.0, 0.9);
    }
    #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'narwhal-coupe-glass';
  return m;
}

/* ---------- scoops ---------- */
const SCOOPS = [
  { c: [-0.29, 0.44, -0.02], r: 0.21, base: '#fff1d4', deep: '#f2dcb2', dot: '#5b4038', dots: 0.06, seed: 1 },  // vanilla bean
  { c: [0.0, 0.47, 0.03], r: 0.23, base: '#ffb8cc', deep: '#f394b2', dot: '#e8577f', dots: 0.05, seed: 2 },    // strawberry
  { c: [0.29, 0.44, -0.02], r: 0.21, base: '#c3f0d9', deep: '#9fdcc0', dot: '#6a4436', dots: 0.08, seed: 3 },  // mint chip
];
function buildScoops(rand) {
  const parts = [];
  const c = new THREE.Color(), base = new THREE.Color(), deep = new THREE.Color(), dot = new THREE.Color();
  for (const s of SCOOPS) {
    const g = new THREE.SphereGeometry(1, 38, 24);
    const P = g.attributes.position, col = new Float32Array(P.count * 3);
    base.set(s.base); deep.set(s.deep); dot.set(s.dot);
    const o = s.seed * 17.3;
    for (let i = 0; i < P.count; i++) {
      let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const ang = Math.atan2(z, x);
      // scooped surface: soft lumps, a few folds, a ragged frilly skirt where the scoop edge curled
      const n1 = noise3(x * 2.6 + o, y * 2.6, z * 2.6), n2 = noise3(x * 6 + o, y * 6 + 3, z * 6);
      const skirt = Math.exp(-(((y + 0.5) / 0.1) ** 2)) * (0.7 + 0.3 * Math.sin(ang * 9 + n1 * 3)) * (0.8 + 0.4 * n2);
      let r = 1 + 0.07 * n1 + 0.025 * n2 + 0.08 * skirt;
      if (y < -0.45) r *= 1 - 0.35 * sstep(-0.45, -1, y); // tucked into the bowl
      x *= r; z *= r; y *= r * (y > 0 ? 0.96 : 0.9);
      P.setXYZ(i, x * s.r + s.c[0], y * s.r + s.c[1], z * s.r + s.c[2]);
      // colour: deeper in the folds and under the skirt, specks of bean / berry / chocolate
      const shade = sstep(0.05, -0.12, n2 * 0.7 + n1 * 0.4) * 0.6 + sstep(-0.3, -0.55, y / r) * 0.5;
      c.copy(base).lerp(deep, Math.min(1, shade));
      const sp = hash3(Math.floor(x * 9 + 40), Math.floor(y * 9 + 40), Math.floor(z * 9 + 40 + s.seed * 100));
      if (sp < s.dots && y > -0.35) c.lerp(dot, 0.85);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  }
  // merge (index offsets) into one geometry
  const out = new THREE.BufferGeometry();
  let n = 0; const pos = [], col = [], idx = [];
  for (const g of parts) {
    pos.push(...g.attributes.position.array); col.push(...g.attributes.color.array);
    for (const v of g.index.array) idx.push(v + n);
    n += g.attributes.position.count;
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(idx);
  out.computeVertexNormals();
  return out;
}

function buildSprinkles(rand) {
  const geo = new THREE.CapsuleGeometry(0.009, 0.034, 2, 5);
  const N = 40;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0, envMapIntensity: 0.5 });
  mat.emissive = new THREE.Color('#ffffff'); mat.emissiveIntensity = 0.15;
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  const cols = ['#ffffff', '#9fd8ff', '#ffe58a', '#c9b6ff', '#ff9fbf', '#a8f0c6'].map((h) => new THREE.Color(h));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), up = new THREE.Vector3(), t = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  let k = 0;
  for (let tries = 0; k < N && tries < 400; tries++) {
    const s = SCOOPS[Math.floor(rand() * 3)];
    up.set(rand() * 2 - 1, rand() * 0.9 + 0.1, rand() * 2 - 1).normalize();
    if (up.y < 0.2 || up.z < -0.2) continue; // the top and the front
    p.set(...s.c).addScaledVector(up, s.r * 0.98);
    t.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(up).normalize();
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), t);
    m.compose(p, q, one);
    mesh.setMatrixAt(k, m); mesh.setColorAt(k, cols[k % cols.length]);
    k++;
  }
  mesh.count = k;
  return mesh;
}

/* ---------- the fan wafer and the cherry ---------- */
function waferTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#f3cf92'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(196,132,70,0.75)'; g.lineWidth = 5;
  for (let i = -128; i < 256; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke(); g.beginPath(); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke(); }
  g.strokeStyle = 'rgba(255,240,210,0.55)'; g.lineWidth = 2;
  for (let i = -128; i < 256; i += 32) { g.beginPath(); g.moveTo(i + 3, 0); g.lineTo(i + 131, 128); g.stroke(); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(5, 5);
  return tex;
}
function buildWafer() {
  // a fan wafer: a rounded wedge with a scalloped top edge
  const sh = new THREE.Shape();
  const a0 = -0.42, a1 = 0.42, R = 0.3;
  sh.moveTo(0, 0);
  for (let i = 0; i <= 24; i++) {
    const a = a0 + (a1 - a0) * i / 24, r = R * (1 - 0.04 * Math.abs(Math.sin(i * Math.PI / 4)));
    sh.lineTo(Math.sin(a) * r, Math.cos(a) * r);
  }
  sh.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -0.011);
  return g;
}
function buildCherry() {
  const g = new THREE.SphereGeometry(0.075, 24, 18);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { // a dimple on top, a little wider than tall
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const d = Math.exp(-((x * x + z * z) / 0.0012)) * (y > 0 ? 1 : 0);
    P.setXYZ(i, x * 1.06, y * 0.95 - 0.022 * d, z * 1.06);
  }
  g.computeVertexNormals();
  const stem = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(0.01, 0.12, 0), new THREE.Vector3(0.06, 0.16, 0.0)), 10, 0.007, 6);
  return { g, stem };
}

function shadowMesh() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 12; i++) { const x = i / 12; gr.addColorStop(x, `rgba(70,60,110,${(0.3 * Math.exp(-x * x / 0.3) * (1 - x ** 4)).toFixed(3)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.4), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.position.set(0, 0.005, 0.03); m.renderOrder = -1; m.raycast = () => {};
  return m;
}

export function makeSundae() {
  const rand = rng(11);
  const group = new THREE.Group();
  const squashG = new THREE.Group(); // the coupe squashes a touch, pivot on the taskbar
  const scoopG = new THREE.Group();  // the scoops wobble on top of that
  group.add(shadowMesh(), squashG);
  squashG.add(scoopG);

  const iceMat = pastel(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, sheen: 0.8, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffffff'), clearcoat: 0.15, clearcoatRoughness: 0.5, envMapIntensity: 0.5 }), { glow: 0.2, key: 'scoops' });
  const scoops = new THREE.Mesh(buildScoops(rand), iceMat);
  const sprinkles = buildSprinkles(rand); sprinkles.raycast = () => {};
  scoopG.add(scoops, sprinkles);

  const wafer = new THREE.Mesh(buildWafer(), pastel(new THREE.MeshStandardMaterial({ map: waferTexture(), roughness: 0.75, envMapIntensity: 0.4 }), { glow: 0.12, key: 'wafer' }));
  wafer.position.set(0.18, 0.55, -0.16); wafer.rotation.set(-0.15, 0.25, -0.45);
  scoopG.add(wafer);
  const ch = buildCherry();
  const cherryMat = pastel(new THREE.MeshPhysicalMaterial({ color: '#ff5f86', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.9 }), { glow: 0.14, key: 'cherry' });
  const cherry = new THREE.Mesh(ch.g, cherryMat);
  const stem = new THREE.Mesh(ch.stem, new THREE.MeshStandardMaterial({ color: '#7cc47a', roughness: 0.5 }));
  cherry.add(stem);
  cherry.position.set(0.4, 0.56, 0.17); cherry.rotation.z = -0.3;
  scoopG.add(cherry);

  const coupe = new THREE.Mesh(buildCoupe(), glassMaterial());
  coupe.renderOrder = 2;
  squashG.add(coupe);

  // seat: on top of the scoops
  const top = new THREE.Object3D(); top.position.set(0, SEAT_Y, 0);
  scoopG.add(top);

  const sq = { x: 1, v: 0 }, wob = { x: 0, v: 0 };
  function bump(a) { sq.v -= 0.9 * a; wob.v += 1.6 * a * (Math.random() < 0.5 ? -1 : 1); }
  function update(dt, o) {
    const n = Math.ceil(dt / 0.01), h = dt / n;
    const rest = o.home ? 0.975 : 1; // the narwhal's weight sinks the soft scoops a little
    for (let i = 0; i < n; i++) {
      sq.v += (-(sq.x - rest) * 220 - sq.v * 8) * h; sq.x += sq.v * h;
      wob.v += (-wob.x * 150 - wob.v * 6) * h; wob.x += wob.v * h;
    }
    sq.x = THREE.MathUtils.clamp(sq.x, 0.8, 1.15);
    // the scoops squash about the bowl top; the glass only gives a little
    scoopG.position.y = BOWL_TOP * (1 - sq.x);
    scoopG.scale.set(1 + (1 - sq.x) * 0.6, sq.x, 1 + (1 - sq.x) * 0.6);
    scoopG.rotation.z = wob.x * 0.05;
    const g = 1 - (1 - sq.x) * 0.15;
    squashG.scale.set(1 + (1 - g) * 0.5, g, 1 + (1 - g) * 0.5);
  }
  function seatFrame(out) { group.updateMatrixWorld(true); return out.copy(top.matrixWorld); }
  return { group, pick: scoops, pickAll: group, seatFrame, bump, update };
}
