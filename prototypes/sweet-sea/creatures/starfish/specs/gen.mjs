// Generates the starfish's Forge specs (the arms are five copies of one recipe, so the JSON is
// written by this script, not by hand):
//   body.json        the iced-cookie starfish: a golden biscuit star, a pillowy flood of pastel
//                    royal icing on the front (+Z), a piped white outline, sugar-pearl tubercles
//                    along every arm and a few rainbow sprinkles. Neutral icing (tinted in the
//                    shader by zone), the face is added in three.js.
//   minicookie.json  a little round iced cookie for the jar (icing tinted per instance)
// usage (from the repo root): node prototypes/sweet-sea/creatures/starfish/specs/gen.mjs
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const r3 = (v) => v.map((x) => +x.toFixed(4));
const deg = Math.PI / 180;

// the star: arm k points along angle 90° + 72°k (k = 0 up, 1 upper left, 2 lower left, 3 lower right, 4 upper right)
export const ARM = { root: 0.08, tip: 0.318, rRoot: 0.118, rTip: 0.074, half: 0.06 };
const dirOf = (k) => { const a = (90 + 72 * k) * deg; return [Math.cos(a), Math.sin(a)]; };

const COOKIE = '#eab06a', ICING = '#ffb4c8', PIPE = '#fffdf9', PEARL = '#fffaf4';
const SPRINKLES = ['#7cc8ff', '#ffd25e', '#8fdc7c', '#b99bff', '#ffa86b'];

/* ---------- 2D footprint of the biscuit (for the piping path) ---------- */
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return [Math.hypot(px - ax - dx * t, py - ay - dy * t), t];
}
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
function star2d(x, y) {
  let d = Infinity;
  for (let k = 0; k < 5; k++) {
    const [cx, cy] = dirOf(k);
    const [dd, t] = segDist(x, y, cx * ARM.root, cy * ARM.root, cx * ARM.tip, cy * ARM.tip);
    const v = dd - (ARM.rRoot + (ARM.rTip - ARM.rRoot) * t);
    d = d === Infinity ? v : smin(d, v, 0.08);
  }
  return d;
}
/** a closed outline `inset` inside the biscuit edge, sampled by angle */
function outline(inset, n) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 90 * deg;
    let lo = 0, hi = 0.6;
    for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (star2d(Math.cos(a) * m, Math.sin(a) * m) < -inset) lo = m; else hi = m; }
    pts.push([Math.cos(a) * lo, Math.sin(a) * lo]);
  }
  return pts;
}

function body() {
  const parts = [];
  // biscuit: a plump core and five tapered arms, flattened into a soft-edged cookie
  parts.push({ id: 'core', shape: 'ellipsoid', center: [0, 0, 0], radii: [0.2, 0.2, 0.12], color: COOKIE, zone: 'cookie' });
  for (let k = 0; k < 5; k++) {
    const [cx, cy] = dirOf(k);
    parts.push({ id: `arm${k}`, shape: 'roundCone', a: r3([cx * ARM.root, cy * ARM.root, 0]), b: r3([cx * ARM.tip, cy * ARM.tip, 0]), ra: ARM.rRoot, rb: ARM.rTip, blend: 0.08, color: COOKIE, zone: 'cookie' });
  }
  parts.push({ id: 'bake-flat', op: 'intersect', shape: 'roundBox', center: [0, 0, -0.004], half: [1, 1, ARM.half], round: 0, blend: 0.04 });
  // a gently domed back (a soft-baked cookie rises a little in the middle)
  parts.push({ id: 'back-dome', shape: 'ellipsoid', center: [0, 0, -0.03], radii: [0.17, 0.17, 0.05], blend: 0.05, color: COOKIE, zone: 'cookie' });

  // flood icing on the front: a pillow star inside the piping
  const zI = 0.05;
  parts.push({ id: 'ice-core', shape: 'ellipsoid', center: [0, 0, zI + 0.006], radii: [0.175, 0.175, 0.05], blend: 0.03, color: ICING, zone: 'icing' });
  for (let k = 0; k < 5; k++) {
    const [cx, cy] = dirOf(k), rot = [0, 0, 90 + 72 * k];
    parts.push({ id: `ice${k}a`, shape: 'ellipsoid', center: r3([cx * 0.17, cy * 0.17, zI]), radii: [0.11, 0.082, 0.038], rotate: rot, blend: 0.035, color: ICING, zone: 'icing' });
    parts.push({ id: `ice${k}b`, shape: 'ellipsoid', center: r3([cx * 0.262, cy * 0.262, zI - 0.002]), radii: [0.075, 0.062, 0.034], rotate: rot, blend: 0.035, color: ICING, zone: 'icing' });
    parts.push({ id: `ice${k}c`, shape: 'ellipsoid', center: r3([cx * 0.318, cy * 0.318, zI - 0.004]), radii: [0.05, 0.054, 0.032], rotate: rot, blend: 0.035, color: ICING, zone: 'icing' });
  }
  // piped outline, just inside the biscuit edge
  const path = outline(0.022, 150);
  const zP = 0.062;
  const pts = path.map(([x, y]) => r3([x, y, zP - 0.005 * Math.min(1, Math.hypot(x, y) / 0.35)]));
  pts.push(pts[0]);
  parts.push({ id: 'piping', shape: 'tube', points: pts, radii: pts.map(() => 0.0145), jointBlend: 0.004, blend: 0.012, color: PIPE, zone: 'piping', solid: true });

  // sugar-pearl tubercles along each arm (smaller toward the tip) and a little crown around the face
  for (let k = 0; k < 5; k++) {
    const [cx, cy] = dirOf(k);
    [[0.2, 0.019], [0.256, 0.0175], [0.307, 0.0155]].forEach(([d, r], i) => {
      const z = zI + (i === 0 ? 0.034 : i === 1 ? 0.03 : 0.026);
      parts.push({ id: `pearl${k}${i}`, shape: 'sphere', center: r3([cx * d, cy * d, z]), radius: r, blend: 0.006, color: PEARL, zone: 'deco', solid: true });
    });
  }
  // rainbow sprinkles lying on the icing, beside the pearls
  let si = 0;
  for (let k = 0; k < 5; k++) {
    const a = (90 + 72 * k) * deg;
    for (const [d, side, tilt] of [[0.228, 1, 35], [0.283, -1, -30]]) {
      if ((k + (side > 0 ? 0 : 1)) % 2) continue; // every other side: a few, not a carpet
      const ox = Math.cos(a) * d - Math.sin(a) * 0.038 * side, oy = Math.sin(a) * d + Math.cos(a) * 0.038 * side;
      const t = a + tilt * deg, L = 0.017;
      const z = zI + 0.03 - 0.004 * (d > 0.25);
      parts.push({ id: `spr${si}`, shape: 'roundCone', a: r3([ox - Math.cos(t) * L, oy - Math.sin(t) * L, z]), b: r3([ox + Math.cos(t) * L, oy + Math.sin(t) * L, z]), ra: 0.0095, rb: 0.0095, blend: 0.005, color: SPRINKLES[si % SPRINKLES.length], zone: 'deco', solid: true });
      si++;
    }
  }
  return {
    name: 'starfish-body',
    notes: 'Star in the XY plane, face +Z, centre at the origin. Zones: cookie, icing, piping, deco. Arm k points at 90°+72°k.',
    bounds: [[-0.45, -0.42, -0.13], [0.45, 0.47, 0.14]],
    resolution: 200, smooth: 2, colorSharpness: 70,
    material: { preset: 'soft' },
    parts,
  };
}

function minicookie() {
  const parts = [];
  parts.push({ id: 'biscuit', shape: 'roundBox', center: [0, 0.03, 0], half: [0.09, 0.022, 0.09], round: 0.02, color: COOKIE, zone: 'cookie' });
  parts.push({ id: 'round', op: 'intersect', shape: 'ellipsoid', center: [0, 0.03, 0], radii: [0.105, 0.2, 0.105], blend: 0.01 });
  parts.push({ id: 'icing', shape: 'ellipsoid', center: [0, 0.052, 0], radii: [0.078, 0.018, 0.078], blend: 0.012, color: '#ffffff', zone: 'icing' });
  const ring = [];
  for (let i = 0; i <= 48; i++) { const a = (i / 48) * Math.PI * 2; ring.push(r3([Math.cos(a) * 0.08, 0.055, Math.sin(a) * 0.08])); }
  parts.push({ id: 'pipe', shape: 'tube', points: ring, radii: ring.map(() => 0.009), jointBlend: 0.003, blend: 0.006, color: PIPE, zone: 'piping', solid: true });
  [[0, 0.07, 0, 0.013], [0.04, 0.066, 0.02, 0.009], [-0.035, 0.066, 0.03, 0.009], [-0.01, 0.066, -0.045, 0.009]].forEach(([x, y, z, r], i) =>
    parts.push({ id: `p${i}`, shape: 'sphere', center: [x, y, z], radius: r, blend: 0.004, color: PEARL, zone: 'deco', solid: true }));
  return {
    name: 'starfish-minicookie', notes: 'A round iced cookie, flat on y=0, radius ~0.1.',
    bounds: [[-0.13, -0.02, -0.13], [0.13, 0.11, 0.13]], resolution: 110, smooth: 2, colorSharpness: 70,
    material: { preset: 'soft' }, parts,
  };
}

writeFileSync(resolve(here, 'body.json'), JSON.stringify(body(), null, 1));
writeFileSync(resolve(here, 'minicookie.json'), JSON.stringify(minicookie(), null, 1));
console.log('wrote body.json, minicookie.json');
