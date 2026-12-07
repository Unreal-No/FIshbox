// teacup.js: the octopus's home: a pastel porcelain teacup on a saucer, with milk tea inside.
// Local frame: saucer bottom at y=0, cup rim at y≈0.575 (outer radius ≈0.465), saucer radius 0.6.
// The octopus's origin (the underside of its pudding) sits at y=SEAT, a little under the tea.
//
// API
//   makeTeacup() → { group, rim: {y, r}, seatY(), bump(amount), splash(amount), update(dt, {home, time, octoPos?, sink}) }
//     bump(a)    a push from the octopus (landing / launch / click): the cup hops and rattles on the
//                saucer (porcelain is stiff: a clink, not a squash) and the tea sloshes
//     splash(a)  rings on the tea (the octopus leaving or landing in it)
//     seatY()    the seat height now (follows the cup's hop)
import * as THREE from 'three';

export const SEAT = 0.435;
export const RIM = { y: 0.575, r: 0.462, inner: 0.44 };
const TEA_Y = 0.468;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// a smooth lathe profile through control points (r, y), resampled evenly by arc length
function profile(ctrl, n) {
  const curve = new THREE.SplineCurve(ctrl.map(([r, y]) => new THREE.Vector2(r, y)));
  return curve.getSpacedPoints(n - 1);
}

const CUP_CTRL = [
  [0.0, 0.05], [0.12, 0.052], [0.165, 0.047], [0.182, 0.045], [0.196, 0.05], [0.205, 0.068],
  [0.228, 0.094], [0.27, 0.13], [0.33, 0.196], [0.386, 0.285], [0.427, 0.38], [0.452, 0.47],
  [0.462, 0.535], [0.466, 0.562], [0.458, 0.578], [0.446, 0.574], [0.44, 0.552], [0.432, 0.47],
  [0.408, 0.38], [0.364, 0.285], [0.302, 0.2], [0.23, 0.145], [0.12, 0.124], [0.0, 0.12],
];
const SAUCER_CTRL = [
  [0.0, 0.012], [0.2, 0.012], [0.255, 0.008], [0.27, 0.0], [0.3, 0.0], [0.32, 0.014], [0.42, 0.032],
  [0.52, 0.052], [0.58, 0.07], [0.603, 0.083], [0.598, 0.093], [0.575, 0.088], [0.5, 0.068],
  [0.4, 0.052], [0.3, 0.044], [0.245, 0.046], [0.215, 0.052], [0.19, 0.046], [0.0, 0.044],
];

const PINK = '#f7a3bd', PINK_DEEP = '#ec7fa2', MINT = '#9fdcc0', CREAM = '#fffaf5', WARM = '#fbf0e6';

// paint a lathe texture: rows follow the profile (v = arc length), columns go around (u)
function latheTexture(pts, paint, W = 1024, H = 512) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  // profile row → (r, y, inside?) lookup; canvas row 0 is v=1 (the end of the profile)
  const rowInfo = (row) => {
    const v = 1 - (row + 0.5) / H, k = v * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(k)), f = k - i;
    const a = pts[i], b = pts[i + 1];
    return { r: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, i: k / (pts.length - 1), down: b.y < a.y };
  };
  paint(g, W, H, rowInfo);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = THREE.RepeatWrapping;
  return t;
}
const rowOf = (pts, H, pred) => { // canvas rows (top..bottom) where pred(point) holds
  const rows = [];
  for (let row = 0; row < H; row++) {
    const v = 1 - (row + 0.5) / H, k = Math.round(v * (pts.length - 1));
    if (pred(pts[k], k)) rows.push(row);
  }
  return rows;
};

function flower(g, x, y, s, sx, petal, centre) { // a little five-petal flower, sx = horizontal stretch
  g.save(); g.translate(x, y); g.scale(sx, 1);
  g.fillStyle = petal;
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 2 / 5 - Math.PI / 2;
    g.beginPath(); g.ellipse(Math.cos(a) * s * 0.55, Math.sin(a) * s * 0.55, s * 0.42, s * 0.34, a, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = centre; g.beginPath(); g.arc(0, 0, s * 0.26, 0, Math.PI * 2); g.fill();
  g.restore();
}
function leaf(g, x, y, s, sx, a, col) {
  g.save(); g.translate(x, y); g.scale(sx, 1); g.rotate(a);
  g.fillStyle = col; g.beginPath(); g.ellipse(0, 0, s, s * 0.42, 0, 0, Math.PI * 2); g.fill(); g.restore();
}

function cupTexture(pts) {
  const L = pts.reduce((s, p, i) => (i ? s + p.distanceTo(pts[i - 1]) : 0), 0);
  // the outer wall ends where the profile reaches the rim top
  let rimK = 0; pts.forEach((p, k) => { if (p.y > pts[rimK].y) rimK = k; });
  return latheTexture(pts, (g, W, H) => {
    g.fillStyle = CREAM; g.fillRect(0, 0, W, H);
    const pxV = H / L; // px per unit along the profile
    const rowY = (pred) => rowOf(pts, H, pred);
    const band = (rows, col) => { if (!rows.length) return; g.fillStyle = col; g.fillRect(0, rows[0], W, rows[rows.length - 1] - rows[0] + 1); };
    // inside: warm porcelain
    band(rowY((p, k) => k > rimK + 2 && p.y < 0.5), WARM);
    // rim: a pink band over the lip, inside and out
    band(rowY((p, k) => (k <= rimK && p.y > 0.515) || (k > rimK && p.y > 0.528)), PINK);
    // a thin line under the rim band and one low on the bowl
    band(rowY((p, k) => k <= rimK && p.y > 0.488 && p.y < 0.497), PINK_DEEP);
    band(rowY((p, k) => k <= rimK && p.y > 0.155 && p.y < 0.166), PINK);
    // foot ring
    band(rowY((p, k) => k <= rimK && p.y < 0.075 && p.x > 0.15), PINK);
    // flower garland round the bowl (sized in world units so they stay round)
    const rows = rowY((p, k) => k <= rimK && p.y > 0.27 && p.y < 0.45);
    if (rows.length) {
      const midRow = (rows[0] + rows[rows.length - 1]) / 2;
      const k = Math.round((1 - (midRow + 0.5) / H) * (pts.length - 1)), r = pts[k].x;
      const pxU = W / (2 * Math.PI * r), sx = pxU / pxV;
      const N = 9;
      for (let i = 0; i < N; i++) {
        const x = (i + 0.5) / N * W, s = 0.045 * pxV;
        for (const dx of [-W, 0, W]) {
          leaf(g, x + dx - s * 1.0 * sx, midRow + s * 0.55, s * 0.62, sx, -0.5, MINT);
          leaf(g, x + dx + s * 1.0 * sx, midRow + s * 0.6, s * 0.55, sx, 0.6, MINT);
          flower(g, x + dx, midRow, s, sx, i % 3 === 1 ? '#ffc4d4' : PINK, '#ffe08a');
          // small dots between the flowers
          g.fillStyle = PINK; g.beginPath(); g.ellipse(x + dx + W / N / 2, midRow - s * 0.2, s * 0.16 * sx, s * 0.16, 0, 0, Math.PI * 2); g.fill();
        }
      }
    }
  });
}
function saucerTexture(pts) {
  return latheTexture(pts, (g, W, H) => {
    g.fillStyle = CREAM; g.fillRect(0, 0, W, H);
    const rowY = (pred) => rowOf(pts, H, pred);
    const band = (rows, col) => { if (!rows.length) return; g.fillStyle = col; for (const r of rows) g.fillRect(0, r, W, 1); };
    band(rowY((p) => p.x > 0.545), PINK);
    band(rowY((p, k) => k > pts.length * 0.5 && p.x > 0.49 && p.x < 0.505), PINK_DEEP);
    // polka dots on the inner well
    const rows = rowY((p, k) => k > pts.length * 0.5 && p.x > 0.36 && p.x < 0.44);
    if (rows.length) {
      const mid = (rows[0] + rows[rows.length - 1]) / 2;
      for (let i = 0; i < 22; i++) { g.fillStyle = i % 2 ? '#ffc4d4' : MINT; g.beginPath(); g.ellipse((i + 0.5) / 22 * W, mid, 6, 4, 0, 0, Math.PI * 2); g.fill(); }
    }
  }, 1024, 256);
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
  draw(c.getContext('2d'), c.width, c.height);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.raycast = () => {}; m.renderOrder = -1;
  return m;
}

const porcelain = (map) => new THREE.MeshPhysicalMaterial({
  map, roughness: 0.22, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 0.6,
  emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.16, side: THREE.DoubleSide,
});

export function makeTeacup() {
  const group = new THREE.Group();
  const body = new THREE.Group();   // the cup: hops and rattles
  const saucerG = new THREE.Group();
  group.add(saucerG, body);

  const cupPts = profile(CUP_CTRL, 64);
  const cup = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 56), porcelain(cupTexture(cupPts)));
  cup.rotation.y = -Math.PI / 2; // start the pattern at the back seam
  const sPts = profile(SAUCER_CTRL, 40);
  const saucer = new THREE.Mesh(new THREE.LatheGeometry(sPts, 56), porcelain(saucerTexture(sPts)));
  saucerG.add(saucer);

  // handle: a chunky loop on the right
  const hGeo = new THREE.TorusGeometry(0.105, 0.033, 12, 28, Math.PI * 1.3);
  hGeo.rotateZ(-Math.PI * 0.65); hGeo.scale(1, 1.25, 1);
  const handle = new THREE.Mesh(hGeo, new THREE.MeshPhysicalMaterial({ color: '#fcc9d8', roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 0.6, emissive: '#fcc9d8', emissiveIntensity: 0.16 }));
  handle.position.set(0.45, 0.33, 0);
  body.add(cup, handle);

  // milk tea with ring ripples and a slosh
  const teaGeo = new THREE.RingGeometry(0.001, 0.432, 48, 10);
  teaGeo.rotateX(-Math.PI / 2);
  const TU = { uRip: { value: new THREE.Vector4(0, -9, 0, 0) }, uSlosh: { value: new THREE.Vector2() }, uTime: { value: 0 } };
  const teaMat = new THREE.MeshPhysicalMaterial({ color: '#e7bf93', roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.8, emissive: '#e7bf93', emissiveIntensity: 0.12 });
  teaMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, TU);
    sh.vertexShader = 'uniform vec4 uRip; uniform vec2 uSlosh; uniform float uTime;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float r = length(position.xz), age = uTime - uRip.y;
          float front = age * 0.55;
          float ring = uRip.x * exp(-age * 1.6) * exp(-pow((r - front) * 9.0, 2.0)) * sin((r - front) * 40.0);
          transformed.y += 0.012 * ring + uSlosh.x * position.x + uSlosh.y * position.z;
        }`);
  };
  const tea = new THREE.Mesh(teaGeo, teaMat);
  tea.position.y = TEA_Y; tea.raycast = () => {};
  body.add(tea);

  // contact shadow under the saucer + the octopus's own soft shadow when it walks or swims low
  const shadow = shadowMesh(1.7, 1.3, (g, w, h) => {
    const u = w / 1.7;
    gauss(g, w / 2 + 0.12 * u, h / 2 - 0.06 * u, 0.78 * u, 0.55 * u, 0.22, '28,36,78', 0.5);
    gauss(g, w / 2 + 0.03 * u, h / 2, 0.62 * u, 0.48 * u, 0.4, '16,20,48', 0.62);
  });
  shadow.position.y = 0.003;
  group.add(shadow);
  const oShadow = shadowMesh(1, 1, (g, w, h) => gauss(g, w / 2, h / 2, w / 2, h / 2, 0.6, '24,32,70', 0.5));
  oShadow.position.y = 0.002; oShadow.visible = false; oShadow.material.opacity = 0;
  group.add(oShadow);

  // springs: cup hop (y), rattle (roll on the saucer), tea slosh, ripple
  const sp = { y: 0, yv: 0, rz: 0, rzv: 0, rx: 0, rxv: 0, sx: 0, sxv: 0, sz: 0, szv: 0, rip: 0, ripT: -9, time: 0 };
  const tmp = new THREE.Vector3();
  const api = {
    group, cup: body, rim: RIM,
    seatY: () => SEAT + sp.y,
    bump(amount) {
      sp.yv += 0.32 * amount;
      const s = Math.random() < 0.5 ? -1 : 1;
      sp.rzv += s * 0.55 * amount; sp.rxv += (Math.random() - 0.5) * 0.5 * amount;
      sp.sxv += s * 0.35 * amount; sp.szv += (Math.random() - 0.5) * 0.3 * amount;
    },
    splash(amount) { sp.rip = Math.min(1.4, amount); sp.ripT = sp.time; },
    update(dt, { octoPos, home = 0 } = {}) {
      sp.time += dt;
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        const g = sp.y > 0 ? 12 : 0; // a hop comes down under gravity, then rings stiffly on the saucer
        sp.yv += (-sp.y * (sp.y < 0 ? 2600 : 900) - sp.yv * (sp.y < 0 ? 40 : 10) - g) * h; sp.y += sp.yv * h;
        const W = 2 * Math.PI * 7;
        sp.rzv += (-sp.rz * W * W - sp.rzv * 2 * 0.12 * W) * h; sp.rz += sp.rzv * h;
        sp.rxv += (-sp.rx * W * W - sp.rxv * 2 * 0.14 * W) * h; sp.rx += sp.rxv * h;
        const WS = 2 * Math.PI * 2.1;
        sp.sxv += (-sp.sx * WS * WS - sp.sxv * 2 * 0.1 * WS) * h; sp.sx += sp.sxv * h;
        sp.szv += (-sp.sz * WS * WS - sp.szv * 2 * 0.1 * WS) * h; sp.sz += sp.szv * h;
      }
      sp.y = THREE.MathUtils.clamp(sp.y, -0.01, 0.05);
      sp.rz = THREE.MathUtils.clamp(sp.rz, -0.05, 0.05); sp.rx = THREE.MathUtils.clamp(sp.rx, -0.04, 0.04);
      body.position.y = sp.y;
      body.rotation.set(sp.rx, 0, sp.rz);
      saucerG.rotation.set(-sp.rx * 0.2, 0, -sp.rz * 0.25);
      TU.uTime.value = sp.time;
      TU.uRip.value.set(sp.rip, sp.ripT, 0, 0);
      TU.uSlosh.value.set(THREE.MathUtils.clamp(sp.sx, -0.1, 0.1), THREE.MathUtils.clamp(sp.sz, -0.1, 0.1));
      shadow.material.opacity = 1 - Math.min(0.4, sp.y * 6);

      if (octoPos) {
        group.updateMatrixWorld();
        const l = group.worldToLocal(tmp.copy(octoPos));
        const hgt = Math.max(0, l.y - 0.25);
        const op = 0.32 * Math.pow(Math.max(0, 1 - hgt / 2.4), 2) * (1 - home);
        oShadow.material.opacity += (op - oShadow.material.opacity) * Math.min(1, dt * 8);
        oShadow.visible = oShadow.material.opacity > 0.004;
        const sc = 0.8 * (1 + hgt * 0.45);
        oShadow.scale.set(sc, sc * 0.75, 1);
        oShadow.position.set(l.x + 0.1 * hgt + 0.04, 0.002, l.z - 0.05);
      }
    },
  };
  return api;
}
