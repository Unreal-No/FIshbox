// donut.js: the gummy shark's home, a pastel glazed donut standing on its edge on the taskbar
// (procedural). Frame: the group's origin is the bottom centre on the taskbar. The ring is built flat
// (axis +Y, glaze on top) and stood up (STAND) with the glazed face to the viewer, leaning back a touch.
//
// API
//   makeDonut() → { group, pick, seatFrame(out: Matrix4), bump(a), update(dt, {sharkHome}) }
//     seatFrame: world matrix of the ring centre: x along the screen, y up toward the top of the rim,
//       z out of the glazed face (scaled with the group). The shark drapes over the top of the rim.
//     bump(a): a push from the shark (launch, landing, click): squash + a wobbly settle.
import * as THREE from 'three';

export const RING = 0.43, TUBE = 0.2, STAND = 1.36;

function rng(seed) { // mulberry32: the same sprinkles on every load
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// where the glaze ends, as the tube angle v (0 = outer equator, π/2 = top), wavy drips around the ring
const glazeEdgeOut = (u) => 0.32 + 0.14 * Math.sin(u * 7 + 0.6) * Math.sin(u * 3 + 1.1) - 0.3 * Math.pow(Math.max(0, Math.sin(u * 11 + 2)), 6);
const glazeEdgeIn = (u) => Math.PI - 0.55 + 0.12 * Math.sin(u * 5 + 2.3);

function buildDonut() {
  const NU = 72, NV = 30;
  const pos = [], col = [], nrm = [], idx = [];
  const dough = new THREE.Color('#eeb073'), doughDeep = new THREE.Color('#d08c50'), doughPale = new THREE.Color('#f8d4a4');
  const glaze = new THREE.Color('#ff94c2'), glazeHi = new THREE.Color('#ffb8d6');
  const c = new THREE.Color(), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= NU; i++) {
    const u = (i / NU) * Math.PI * 2;
    const eo = glazeEdgeOut(u), ei = glazeEdgeIn(u);
    for (let j = 0; j <= NV; j++) {
      const v = (j / NV) * Math.PI * 2 - Math.PI / 2; // −π/2 bottom … π/2 top … 3π/2 bottom (via inside)
      // glaze amount: 1 on top between the outer drip edge and the inner edge
      const g = smooth(eo - 0.06, eo + 0.06, v) * (1 - smooth(ei - 0.06, ei + 0.06, v));
      const r = TUBE * (1 + 0.04 * Math.sin(u * 3 + v * 2)) + 0.012 * g; // a little lumpy, glaze stands proud
      const R = RING + r * Math.cos(v);
      p.set(R * Math.cos(u), r * Math.sin(v) * 0.92, R * Math.sin(u));
      n.set(Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)).normalize();
      pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z);
      // dough: paler band at the equator (where it rose in the fryer), deeper underneath
      c.copy(dough).lerp(doughPale, smooth(0.35, 0, Math.abs(Math.cos(v) > 0 ? v : Math.PI - v)) * 0.7).lerp(doughDeep, smooth(-0.2, -1.2, Math.sin(v)) * 0.6);
      c.lerp(c.clone().copy(glaze).lerp(glazeHi, smooth(0.6, 1.4, v) * (1 - smooth(1.8, 2.4, v))), g);
      col.push(c.r, c.g, c.b);
      if (i < NU && j < NV) {
        const a = i * (NV + 1) + j, b = a + NV + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildSprinkles(rand) {
  const geo = new THREE.CapsuleGeometry(0.011, 0.045, 3, 6);
  const N = 46;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0, envMapIntensity: 0.5 });
  mat.emissive = new THREE.Color('#ffffff'); mat.emissiveIntensity = 0.15;
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  const cols = ['#ffffff', '#9fe0ff', '#fff1a6', '#c9b6ff', '#a8f0c6', '#ff9fbf'].map((h) => new THREE.Color(h));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), up = new THREE.Vector3(), t = new THREE.Vector3();
  let k = 0;
  for (let tries = 0; k < N && tries < 500; tries++) {
    const u = rand() * Math.PI * 2, v = 0.5 + rand() * 2.0; // on the glaze
    if (v < glazeEdgeOut(u) + 0.25 || v > glazeEdgeIn(u) - 0.2) continue;
    const r = TUBE + 0.016, R = RING + r * Math.cos(v);
    p.set(R * Math.cos(u), r * Math.sin(v) * 0.92, R * Math.sin(u));
    up.set(Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)).normalize();
    t.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(up).normalize(); // lies flat, any direction
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), t);
    m.compose(p, q, s);
    mesh.setMatrixAt(k, m); mesh.setColorAt(k, cols[k % cols.length]);
    k++;
  }
  mesh.count = k;
  return mesh;
}

function shadowMesh() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 12; i++) { const x = i / 12; gr.addColorStop(x, `rgba(70,60,110,${(0.32 * Math.exp(-x * x / 0.3) * (1 - x ** 4)).toFixed(3)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.55), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.position.set(0, 0.01, 0.05); m.renderOrder = -1; m.raycast = () => {};
  return m;
}

export function makeDonut() {
  const group = new THREE.Group();
  const squashG = new THREE.Group(); // scaled for the squash, pivot on the taskbar
  const tiltG = new THREE.Group();
  group.add(shadowMesh(), squashG);
  squashG.add(tiltG);
  // stood on its edge, glazed face to the viewer, leaning back a touch; the rim rests on the taskbar
  tiltG.rotation.x = STAND;
  tiltG.position.y = (RING + TUBE) * Math.sin(STAND) + TUBE * 0.92 * Math.cos(STAND) - 0.01;
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.55 });
  mat.onBeforeCompile = (sh) => {
    // keep the pastels bright (same trick as the cupcake: a glow of the paint's own colour)
    // and keep the bright glaze from bleaching to white: soft luminance knee, a little saturation back
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance = diffuseColor.rgb * 0.16;')
      .replace('#include <opaque_fragment>', `{
        float L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
        float Lk = L > 0.72 ? 0.72 + (L - 0.72) * 0.45 : L;
        outgoingLight *= Lk / max(L, 1e-4);
        outgoingLight = max(vec3(0.0), Lk + (outgoingLight - Lk) * 1.3);
      }
      #include <opaque_fragment>`);
  };
  const donut = new THREE.Mesh(buildDonut(), mat);
  const sprinkles = buildSprinkles(rng(7));
  tiltG.add(donut, sprinkles);
  sprinkles.raycast = () => {};
  // seat frame: at the ring centre, x along the screen, y toward the top of the rim, z out of the glaze
  const top = new THREE.Object3D();
  top.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)));
  tiltG.add(top);

  const sq = { x: 1, v: 0 }, wob = { x: 0, v: 0 };
  function bump(a) { sq.v -= 0.9 * a; wob.v += 1.6 * a * (Math.random() < 0.5 ? -1 : 1); }
  function update(dt, o) {
    const n = Math.ceil(dt / 0.01), h = dt / n;
    // a little weight when the shark is curled on top
    const rest = o.sharkHome ? 0.985 : 1;
    for (let i = 0; i < n; i++) {
      sq.v += (-(sq.x - rest) * 260 - sq.v * 9) * h; sq.x += sq.v * h;
      wob.v += (-wob.x * 170 - wob.v * 7) * h; wob.x += wob.v * h;
    }
    sq.x = THREE.MathUtils.clamp(sq.x, 0.8, 1.15);
    squashG.scale.set(1 + (1 - sq.x) * 0.55, sq.x, 1 + (1 - sq.x) * 0.55);
    squashG.rotation.z = wob.x * 0.04;
  }
  function seatFrame(out) { group.updateMatrixWorld(true); return out.copy(top.matrixWorld); }
  return { group, pick: donut, seatFrame, bump, update };
}
