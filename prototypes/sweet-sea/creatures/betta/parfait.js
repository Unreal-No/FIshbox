// parfait.js: the betta's home, a footed parfait glass of layered jelly with bubble-tea pearls,
// topped with a swirl of whipped cream, a cherry and a sprig of mint. All procedural.
// Local frame: base at y=0, glass rim at y≈0.92 (radius ≈0.338), cream peak y≈1.0. The betta's
// origin sits at SEAT when home; collide() lets its fins drape over the rim.
//
// API: makeParfait() → { group, SEAT, bump(a), update(dt, {home, time}), toWorld(local, out),
//   collide(worldPos) → bool (moves the point out of the glass / cream if it is inside) }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const SEAT = new THREE.Vector3(-0.03, 1.17, 0.03);
const RIM_Y = 0.92, CREAM0 = 0.84, CREAM_PEAK = 1.0;

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// outer glass profile (r, y): foot, stem, tulip bowl, rounded lip
const PROFILE = [
  [0.0, 0.0], [0.2, 0.0], [0.232, 0.006], [0.24, 0.018], [0.225, 0.028], [0.1, 0.04], [0.055, 0.07], [0.045, 0.11],
  [0.055, 0.15], [0.1, 0.185], [0.17, 0.225], [0.235, 0.29], [0.275, 0.38], [0.3, 0.5], [0.316, 0.63], [0.328, 0.76],
  [0.334, 0.86], [0.337, 0.91], [0.336, 0.922], [0.33, 0.926], [0.325, 0.92],
];
// glass radius at height y (bowl part)
function glassR(y) {
  for (let i = 9; i < 17; i++) {
    const [r0, y0] = PROFILE[i], [r1, y1] = PROFILE[i + 1];
    if (y <= y1) return r0 + (r1 - r0) * clamp((y - y0) / (y1 - y0), 0, 1);
  }
  return 0.337;
}
const RC = glassR(CREAM0) - 0.012;
const creamTop = (r) => CREAM0 + (CREAM_PEAK - CREAM0) * Math.pow(Math.max(0, 1 - (r / RC) ** 2), 0.75);

function glassMaterial(side) {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#eef9ff', roughness: 0.05, metalness: 0, envMapIntensity: 1.3, clearcoat: 1, clearcoatRoughness: 0.05,
    transparent: true, depthWrite: false, side,
  });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
      { float fres = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normalize(normal))), 0.0, 1.0), 2.2);
        float spec = dot(totalSpecular, vec3(0.3, 0.5, 0.2));
        float a = clamp(0.06 + 0.5 * fres + spec * 0.9, 0.0, 0.85);
        outgoingLight += vec3(0.85, 0.95, 1.0) * fres * 0.35;
        gl_FragColor = vec4(outgoingLight, a); }`);
  };
  m.customProgramCacheKey = () => 'betta-glass-' + side;
  return m;
}

function shadowMesh(w, d, draw) {
  const c = document.createElement('canvas'); c.width = 256; c.height = Math.round(256 * d / w);
  draw(c.getContext('2d'), c.width, c.height);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.raycast = () => {}; m.renderOrder = -1;
  return m;
}
function gauss(g, cx, cy, rx, ry, a, rgb, sigma = 0.55) {
  g.save(); g.translate(cx, cy); g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (let i = 0; i <= 16; i++) { const x = i / 16; gr.addColorStop(x, `rgba(${rgb},${(a * Math.exp(-x * x / (sigma * sigma)) * (1 - x ** 4)).toFixed(4)})`); }
  g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
}

/* ---------- the layered dessert inside, one lathe with banded vertex colours ---------- */
const LAYERS = [ // [top of band, colour]
  [0.36, '#efc9c4'], // milk tea with pearls
  [0.5, '#ff8ab7'],  // strawberry jelly
  [0.565, '#fff4f0'], // cream
  [0.71, '#b892f4'], // ube jelly
  [0.79, '#ffb98e'], // peach jelly
  [9, '#fff8f3'],    // whipped cream
];
function buildContents() {
  const pts = [new THREE.Vector2(0.0, 0.175)];
  for (let y = 0.19; y <= CREAM0 + 1e-6; y += 0.022) pts.push(new THREE.Vector2(Math.max(0.01, glassR(y) - 0.012), y));
  // whipped cream: a soft dome with three stacked piped rings
  const NC = 26;
  for (let i = 1; i <= NC; i++) {
    const t = i / NC, r = RC * (1 - t);
    const ring = 0.018 * Math.pow(Math.sin(Math.PI * 3 * t), 2) * (1 - t * 0.5);
    pts.push(new THREE.Vector2(Math.max(r, 0.0005) + ring * 0.6, creamTop(r) + ring));
  }
  const geo = new THREE.LatheGeometry(pts, 60);
  const P = geo.attributes.position, col = new Float32Array(P.count * 3), c = new THREE.Color(), c2 = new THREE.Color();
  const cols = LAYERS.map(([, h]) => new THREE.Color(h));
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const th = Math.atan2(z, x);
    if (y > CREAM0) { // piped ridges twisting up the cream
      const k = smooth(CREAM0, CREAM0 + 0.03, y) * (1 - smooth(0.96, 1.0, y));
      const s = 1 + 0.05 * k * Math.cos(9 * th + 26 * y);
      x *= s; z *= s; P.setXYZ(i, x, y, z);
    }
    const yb = y + 0.012 * Math.sin(3 * th + 1.3) + 0.006 * Math.sin(7 * th);
    c.copy(cols[0]);
    for (let L = 1; L < cols.length; L++) c.lerp(c2.copy(cols[L]), smooth(LAYERS[L - 1][0] - 0.006, LAYERS[L - 1][0] + 0.006, yb));
    // jelly layers glow a little deeper at the edges
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  return geo;
}

/* ---------- garnish: cherry + stem + mint sprig, merged with vertex colours ---------- */
function tint(geo, hex) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  return geo.index ? geo.toNonIndexed() : geo;
}
function leaf(len, wid) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.bezierCurveTo(wid, len * 0.25, wid * 0.9, len * 0.75, 0, len); s.bezierCurveTo(-wid * 0.9, len * 0.75, -wid, len * 0.25, 0, 0);
  const g = new THREE.ShapeGeometry(s, 10);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { // fold along the midrib and curl back
    const x = P.getX(i), y = P.getY(i);
    P.setZ(i, Math.abs(x) * 0.45 - 0.25 * (y / len) ** 2 * len);
  }
  // thickness: a back face so it reads from both sides
  const back = g.clone(); back.index.array.reverse(); back.translate(0, 0, -0.002);
  const m = mergeGeometries([g, back]); m.computeVertexNormals();
  return m;
}
function buildGarnish() {
  const parts = [];
  const cherry = new THREE.SphereGeometry(0.056, 24, 16); cherry.scale(1, 0.92, 1);
  const cherryPos = new THREE.Vector3(0.26, 0.875, 0.16);
  cherry.translate(cherryPos.x, cherryPos.y, cherryPos.z);
  parts.push(tint(cherry, '#ff5d8f'));
  const stem = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.045, 0), new THREE.Vector3(0.025, 0.09, 0.0), new THREE.Vector3(0.07, 0.12, 0.0), new THREE.Vector3(0.11, 0.125, -0.01),
  ].map((p) => p.add(cherryPos))), 16, 0.0065, 6, false);
  parts.push(tint(stem, '#8bbf6a'));
  const L = [[0.15, 0.065, -0.35, 0.5, 0.3], [0.13, 0.058, 0.4, 0.35, 1.1], [0.11, 0.05, -0.9, 0.6, 2.3], [0.09, 0.042, 0.8, 0.25, -0.9]];
  for (const [len, wid, rz, rx, ry] of L) {
    const g = leaf(len, wid);
    g.rotateX(-rx); g.rotateZ(rz); g.rotateY(ry);
    g.translate(-0.2, 0.89, 0.16);
    parts.push(tint(g, len > 0.12 ? '#7fdcae' : '#9ae8c0'));
  }
  return mergeGeometries(parts.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; }));
}

export function makeParfait() {
  const group = new THREE.Group(); group.name = 'parfait';
  const body = new THREE.Group(); group.add(body);

  const glassGeo = new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 64);
  const back = new THREE.Mesh(glassGeo, glassMaterial(THREE.BackSide)); back.renderOrder = 0;
  const front = new THREE.Mesh(glassGeo, glassMaterial(THREE.FrontSide)); front.renderOrder = 1;

  const contents = new THREE.Mesh(buildContents(), new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.32, envMapIntensity: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.2,
    sheen: 0.3, sheenColor: new THREE.Color('#fff2f6'), emissive: '#ffffff', emissiveIntensity: 0.0,
  }));
  // the layer bands are drawn per pixel (the lathe rows are too far apart for the wavy edges: the
  // vertex colours stair-stepped); the vertex colours stay as the fallback / cream ridges
  const lc = LAYERS.map(([, h]) => new THREE.Color(h)), f3 = (c) => `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
  let bands = `vec3 lay = ${f3(lc[0])};\n`;
  for (let L = 1; L < lc.length; L++) bands += `lay = mix(lay, ${f3(lc[L])}, smoothstep(-aw, aw, yb - ${LAYERS[L - 1][0].toFixed(4)}));\n`;
  contents.material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float th = atan(vCP.z, vCP.x);
        float yb = vCP.y + 0.012 * sin(3.0 * th + 1.3) + 0.006 * sin(7.0 * th);
        float aw = max(0.003, fwidth(yb) * 0.8);
        ${bands}
        diffuseColor.rgb = lay;
      }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * 0.14;`);
  };
  contents.material.customProgramCacheKey = () => 'betta-parfait-layers';

  // bubble-tea pearls pressed against the glass in the bottom layer
  const R = rng(11);
  const NP = 24;
  const pearls = new THREE.InstancedMesh(new THREE.SphereGeometry(0.031, 12, 7), new THREE.MeshPhysicalMaterial({
    color: '#8a5a7c', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.9, emissive: '#5a2f4f', emissiveIntensity: 0.2,
  }), NP);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < NP; i++) {
    const row = i % 3, y = 0.225 + row * 0.048 + R() * 0.01;
    const th = (i / NP) * Math.PI * 2 * 1.0 + R() * 0.25 + row * 0.6;
    const r = glassR(y) - 0.036;
    const s = 0.9 + R() * 0.2;
    mtx.compose(new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r), q, new THREE.Vector3(s, s, s));
    pearls.setMatrixAt(i, mtx);
  }
  const garnish = new THREE.Mesh(buildGarnish(), new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.15, envMapIntensity: 0.7, sheen: 0.2,
  }));
  garnish.material.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * 0.16;`);
  };
  garnish.material.side = THREE.DoubleSide;
  body.add(back, contents, pearls, garnish, front);

  const shadow = shadowMesh(1.6, 1.2, (g, w, h) => {
    const u = w / 1.6;
    gauss(g, w / 2 + 0.12 * u, h / 2 - 0.07 * u, 0.62 * u, 0.48 * u, 0.22, '28,36,78', 0.5);
    gauss(g, w / 2 + 0.02 * u, h / 2, 0.36 * u, 0.3 * u, 0.42, '22,28,64', 0.6);
  });
  shadow.position.y = 0.004;
  group.add(shadow);

  // springs: squash (the whole dessert wobbles like jelly) and a little sway
  const sp = { s: 1, v: 0, x: 0, xv: 0, home: 0 };
  const W = 2 * Math.PI * 2.6, WX = 2 * Math.PI * 2.2;
  const tmp = new THREE.Vector3();
  return {
    group, SEAT,
    get squash() { return sp.s; },
    bump(a) { sp.v -= a * 0.7; sp.xv += (Math.random() - 0.5) * a * 0.5; },
    toWorld: (local, out) => { group.updateMatrixWorld(); return out.copy(local).applyMatrix4(group.matrixWorld); },
    update(dt, { home = false } = {}) {
      sp.home += ((home ? 1 : 0) - sp.home) * Math.min(1, dt * 3);
      const rest = 1 - 0.01 * sp.home;
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        sp.v += (-(sp.s - rest) * W * W - sp.v * 2 * 0.3 * W) * h; sp.s += sp.v * h;
        sp.xv += (-sp.x * WX * WX - sp.xv * 2 * 0.25 * WX) * h; sp.x += sp.xv * h;
      }
      sp.s = clamp(sp.s, 0.86, 1.12);
      const side = 1 / Math.sqrt(sp.s);
      body.scale.set(side, sp.s, side);
      body.rotation.z = clamp(sp.x, -0.05, 0.05);
      shadow.scale.set(1 + (side - 1) * 1.4, 1, 1 + (side - 1) * 1.4);
    },
    // push a world point out of the glass and the cream, so draped fins lie over the rim
    collide(p) {
      const sc = group.scale.x, o = group.position;
      const lx = (p.x - o.x) / sc, ly = (p.y - o.y) / (sc * sp.s), lz = (p.z - o.z) / sc;
      if (ly > CREAM_PEAK + 0.02 || ly < 0.15) {
        if (ly < 0.004) { p.y = o.y + 0.004 * sc; return true; }
        return false;
      }
      const r = Math.hypot(lx, lz);
      const Rg = glassR(Math.min(ly, RIM_Y)) + 0.014;
      const top = r < RC ? creamTop(r) + 0.012 : RIM_Y + 0.012;
      if (r > Rg || ly > top) return false;
      const dOut = Rg - r, dUp = top - ly;
      if (dUp < dOut) p.y = o.y + top * sc * sp.s;
      else {
        const k = r > 1e-4 ? Rg / r : 1;
        p.x = o.x + (r > 1e-4 ? lx * k : Rg) * sc; p.z = o.z + lz * k * sc;
      }
      return true;
    },
  };
}
