// basket.js: the turtle's home, a little woven bread basket lined with a pink gingham napkin whose
// corners hang over the rim. The turtle rests on the napkin like a fresh melon-pan.
// Local frame: base of the basket at y=0, ~1.3 wide along X. The turtle's shell centre sits at SEAT.
//
// makeBasket() → { group, squash, sink, bump(amount), update(dt, { home, time, turtlePos }) }
import * as THREE from 'three';
import { NOISE_GLSL } from './rig.js';

export const SEAT = 0.49;
const RX = 0.6, ZS = 0.74;          // rim radius along X, and the oval's Z squash
const H = 0.3;                      // basket wall height (top of the rolled rim ≈ H + 0.02)
const RIM_R = 0.034;

const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------- the woven basket ---------- */
function basketGeometry() {
  // lathe profile (radius, height): foot, flaring wall, a plump rolled rim, the inner wall and floor
  const prof = [];
  const foot = [[0.0, 0.0], [0.4, 0.0], [0.445, 0.006], [0.462, 0.022]];
  for (const p of foot) prof.push(p);
  for (let i = 1; i <= 10; i++) { const t = i / 10; prof.push([0.462 + (RX - 0.462) * Math.pow(t, 0.8), 0.022 + (H - 0.022) * t]); }
  for (let i = 1; i <= 10; i++) { // the rolled rim: a circle around (RX, H + 0.0)
    const a = -Math.PI / 2 + i / 10 * Math.PI * 1.5;
    prof.push([RX + RIM_R * 0.6 + RIM_R * Math.cos(a) * 1.0, H + RIM_R * 0.3 + RIM_R * Math.sin(a)]);
  }
  prof.push([RX - 0.05, H - 0.03], [0.5, 0.12], [0.42, 0.06], [0.2, 0.05], [0.0, 0.05]);
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 72);
  g.scale(1, 1, ZS);
  g.computeVertexNormals();
  return g;
}

function basketMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: '#f1cf98', roughness: 0.72, sheen: 0.3, sheenColor: new THREE.Color('#fff0d8'), sheenRoughness: 0.6 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj;
        ${NOISE_GLSL}
        float wH = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vObj;
          float px = length(fwidth(p)) + 1e-5;
          float vis = 1.0 - smoothstep(0.004, 0.012, px);
          float th = atan(p.z / ${ZS.toFixed(3)}, p.x);
          float r = length(vec2(p.x, p.z / ${ZS.toFixed(3)}));
          float rim = smoothstep(${(H - 0.012).toFixed(3)}, ${(H + 0.004).toFixed(3)}, p.y) * step(${(RX - 0.03).toFixed(3)}, r);
          // wall: horizontal weavers passing over and under vertical stakes
          float rowH = 0.036;
          float row = floor(p.y / rowH);
          float fy = fract(p.y / rowH);
          float N = 30.0;
          float u = th / 6.2831853 * N;
          float over = 0.5 + 0.5 * cos(6.2831853 * u + 3.14159 * row);
          float strand = sin(3.14159 * fy);
          float wall = pow(strand, 0.6) * (0.55 + 0.45 * over);
          // rim: a twisted braid
          float braid = 0.5 + 0.5 * sin(6.2831853 * (th / 6.2831853 * 46.0 + (p.y - ${H.toFixed(3)}) * 9.0 + atan(p.y - ${H.toFixed(3)}, r - ${(RX + RIM_R * 0.6).toFixed(3)}) / 6.2831853 * 2.0));
          float h = mix(wall, pow(braid, 0.7), rim);
          float tone = tHash3(vec3(row, floor(u * 0.5), 1.0));
          vec3 light = vec3(0.8, 0.52, 0.24), mid = vec3(0.62, 0.34, 0.13), dark = vec3(0.3, 0.14, 0.05);
          vec3 c = mix(dark, mix(mid, light, h), smoothstep(0.0, 0.35, h));
          c *= 0.95 + 0.08 * tone;
          c = mix(c, c * vec3(1.02, 0.98, 0.94), rim * 0.4);
          diffuseColor.rgb = mix(vec3(0.8, 0.52, 0.25), c, mix(0.55, 1.0, vis));
          wH = h * 0.006 * vis;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = tBump(-vViewPosition, normal, wH, faceDirection);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.08;');
  };
  m.customProgramCacheKey = () => 'turtle-basket';
  return m;
}

/* ---------- the gingham napkin ---------- */
// A square napkin laid diagonally into the oval basket: the middle sags onto the floor, the edges ride
// over the rim and the four corners hang down outside with soft folds. uv = napkin coordinates.
function napkinGeometry() {
  const N = 44, pos = [], uv = [], idx = [];
  const TOP = H + RIM_R * 1.3;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const u = i / N * 2 - 1, v = j / N * 2 - 1;
    // diagonal layout: corners point left, right, front and back
    const a = (u + v) * 0.7071, b = (v - u) * 0.7071;
    const px = a * (RX + 0.3) / 1.4142, pz = b * (RX * ZS + 0.27) / 1.4142;
    const th = Math.atan2(pz / ZS, px);
    const rho = Math.hypot(px / RX, pz / (RX * ZS));
    let x, y, z;
    if (rho <= 1) {
      // inside: a soft dip down onto the floor, rising to the rim
      const k = smooth(0.35, 1.0, rho);
      y = 0.15 + (TOP - 0.15) * Math.pow(k, 1.4) + 0.008 * Math.sin(th * 5 + rho * 6) * (1 - k);
      const s = rho * (0.92 + 0.08 * k);
      x = Math.cos(th) * RX * s; z = Math.sin(th) * RX * ZS * s;
    } else {
      // outside: roll over the rim, then hang with folds
      const e = (rho - 1) * RX * 1.05; // hanging length
      const rr = RIM_R * 1.6;
      let out, down;
      const arc = Math.PI / 2 * rr;
      if (e < arc) { const ang = e / rr; out = rr * Math.sin(ang); down = rr * (1 - Math.cos(ang)); }
      else { out = rr + 0.12 * (e - arc); down = rr + (e - arc) * 0.97; }
      const fold = 0.018 * Math.sin(th * 16 + 0.5) * smooth(0, 0.12, e);
      out += fold;
      const R = 1 + out / RX;
      x = Math.cos(th) * RX * R; z = Math.sin(th) * RX * ZS * (1 + out / (RX * ZS));
      y = TOP - down;
    }
    pos.push(x, y, z); uv.push((u + 1) / 2, (v + 1) / 2);
    if (i < N && j < N) { const k0 = j * (N + 1) + i, k1 = k0 + N + 1; idx.push(k0, k1, k0 + 1, k0 + 1, k1, k1 + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function napkinMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.85, sheen: 0.8, sheenColor: new THREE.Color('#fff4f6'), sheenRoughness: 0.6, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vNap;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNap = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vNap;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 q = vNap * 13.0;
          vec2 aa = fwidth(q) * 0.8 + 0.02;
          vec2 d = abs(fract(q) - 0.5);
          vec2 band = 1.0 - smoothstep(0.25 - aa, 0.25 + aa, d);
          float bx = band.x, by = band.y;
          // gingham: white, pale pink where one band crosses, deeper pink where both do
          vec3 white = vec3(1.0, 0.97, 0.95), pink = vec3(1.0, 0.5, 0.58), rose = vec3(0.93, 0.24, 0.35);
          vec3 c = white;
          c = mix(c, pink, clamp(bx + by, 0.0, 1.0) * 0.9);
          c = mix(c, rose, bx * by);
          // woven thread texture and a stitched hem near the edge
          float thread = 0.5 + 0.5 * sin(vNap.x * 900.0) * sin(vNap.y * 900.0);
          float vis = 1.0 - smoothstep(0.3, 0.8, length(fwidth(vNap * 900.0)) * 0.2);
          c *= 1.0 - 0.04 * thread * vis;
          vec2 e = min(vNap, 1.0 - vNap);
          float edge = min(e.x, e.y);
          c = mix(c, rose * 1.02, smoothstep(0.03, 0.022, edge) * (1.0 - smoothstep(0.016, 0.012, edge)) * 0.8);
          diffuseColor.rgb *= c;
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.08;');
  };
  m.customProgramCacheKey = () => 'turtle-napkin';
  return m;
}

/* ---------- soft contact shadows ---------- */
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

export function makeBasket() {
  const group = new THREE.Group(); group.name = 'turtle-basket';
  const body = new THREE.Group();
  group.add(body);
  const basket = new THREE.Mesh(basketGeometry(), basketMaterial());
  body.add(basket);
  const napkin = new THREE.Mesh(napkinGeometry(), napkinMaterial());
  body.add(napkin);

  const shadow = shadowMesh(1.9, 1.5, (g, w, h) => {
    const u = w / 1.9;
    gauss(g, w / 2 + 0.1 * u, h / 2 - 0.05 * u, 0.86 * u, 0.6 * u, 0.22, '28,36,78', 0.5);
    gauss(g, w / 2 + 0.03 * u, h / 2, 0.64 * u, 0.46 * u, 0.42, '22,28,64', 0.6);
  });
  shadow.position.y = 0.003;
  group.add(shadow);
  // the turtle's faint floor shadow while it swims low
  const tShadow = shadowMesh(1, 1, (g, w, h) => gauss(g, w / 2, h / 2, w / 2, h / 2, 0.6, '24,32,70', 0.5));
  tShadow.position.y = 0.003; tShadow.visible = false; tShadow.material.opacity = 0;
  group.add(tShadow);

  const sp = { s: 1, v: 0, rock: 0, rv: 0, nap: 0, nv: 0, home: 0 };
  const W = 2 * Math.PI * 2.0, WR = 2 * Math.PI * 1.4, WN = 2 * Math.PI * 2.6;
  const tmp = new THREE.Vector3();
  const api = {
    group, squash: 1, sink: 0,
    bump(amount) {
      sp.v -= amount * 0.5;
      sp.rv += (Math.random() < 0.5 ? -1 : 1) * amount * 0.18;
      sp.nv += amount * 0.9;
    },
    update(dt, { home = false, turtlePos } = {}) {
      sp.home += ((home ? 1 : 0) - sp.home) * Math.min(1, dt * 3);
      const rest = 1 - 0.012 * sp.home;
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        const acc = -(sp.s - rest) * W * W - sp.v * 2 * 0.32 * W;
        sp.v += acc * h; sp.s += sp.v * h;
        sp.rv += (-sp.rock * WR * WR - sp.rv * 2 * 0.25 * WR) * h; sp.rock += sp.rv * h;
        // the napkin gives under the turtle (a soft cushion)
        const nr = 0.02 * sp.home;
        sp.nv += (-(sp.nap - nr) * WN * WN - sp.nv * 2 * 0.4 * WN) * h; sp.nap += sp.nv * h;
      }
      sp.s = clamp(sp.s, 0.82, 1.14);
      api.squash = sp.s;
      api.sink = clamp(sp.nap, -0.03, 0.06);
      const side = 1 / Math.sqrt(sp.s);
      body.scale.set(side, sp.s, side);
      body.rotation.z = clamp(sp.rock, -0.08, 0.08);
      const spread = 1 + (side - 1) * 1.4;
      shadow.scale.set(spread, 1, spread);

      if (turtlePos) {
        group.updateMatrixWorld();
        const l = group.worldToLocal(tmp.copy(turtlePos));
        const hgt = Math.max(0, l.y - 0.4);
        const op = 0.28 * Math.pow(Math.max(0, 1 - hgt / 2.6), 2) * (1 - sp.home);
        tShadow.material.opacity += (op - tShadow.material.opacity) * Math.min(1, dt * 8);
        tShadow.visible = tShadow.material.opacity > 0.004;
        const sc = 1.0 * (1 + hgt * 0.45);
        tShadow.scale.set(sc, sc * 0.8, 1);
        tShadow.position.set(l.x + 0.12 * hgt + 0.04, 0.003, l.z - 0.05);
      }
    },
  };
  return api;
}
