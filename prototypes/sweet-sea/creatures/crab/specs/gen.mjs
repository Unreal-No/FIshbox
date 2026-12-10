// Writes the crab's Forge sculpt specs (the JSON files next to this script). The macaron foot ring
// is dozens of small blobs with seeded jitter, which is why the specs are generated, not hand-written.
// usage (from the repo root): node prototypes/sweet-sea/creatures/crab/specs/gen.mjs
//
// Frame for every spec: up is +Y, the face (front) is +Z, units match the tank (shell ≈ 0.8 wide).
//   macaron   one macaron: two domed shells, a frilly "foot" under each, the cream filling between.
//             Neutral colours: zone "shell" is tinted per macaron in the shader, zone "cream" a little.
//   claw      a chubby pincer pointing +X: the palm and the lower (fixed) finger, with sprinkles
//   finger    the upper (moving) finger, pivot at the origin, pointing +X
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = (name, spec) => writeFileSync(resolve(here, name + '.json'), JSON.stringify(spec, null, 1) + '\n');
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const r3 = (v) => v.map((x) => +x.toFixed(4));

/* ---------- macaron ---------- */
// heights (y): bottom shell 0..BOT, lower foot, cream, upper foot, dome up to TOP
const R = 0.4;          // shell radius
const Y = { botC: 0.068, footLo: 0.128, cream: 0.19, footHi: 0.256, domeBase: 0.273, domeH: 0.17 };
function footRing(id, y, R0, seed, color) {
  const rnd = rng(seed), parts = [];
  // a soft core ring, then the ruffle: irregular little blobs packed around it, two rows
  parts.push({ id: id + '-core', shape: 'torus', center: [0, y, 0], major: R0 - 0.035, minor: 0.032, blend: 0.03, color, zone: 'shell' });
  const n = 60, rows = [0.014, 0, -0.014];
  for (let row = 0; row < rows.length; row++) for (let i = 0; i < n; i++) {
    const a = (i + row * 0.37 + (rnd() - 0.5) * 0.6) / n * Math.PI * 2;
    const rr = R0 - 0.017 + rnd() * 0.011 - Math.abs(rows[row]) * 0.25;
    const yy = y + rows[row] + (rnd() - 0.5) * 0.01;
    parts.push({ id: `${id}-b${row}-${i}`, shape: 'sphere', center: r3([Math.cos(a) * rr, yy, Math.sin(a) * rr]), radius: +(0.015 + rnd() * 0.008).toFixed(4), blend: 0.012, color, zone: 'shell' });
  }
  return parts;
}
const macaron = {
  name: 'crab-macaron',
  notes: 'One macaron, neutral colours (tinted in the shader by zone). Up +Y, base at y=0, radius 0.4.',
  bounds: [[-0.47, -0.04, -0.47], [0.47, 0.49, 0.47]],
  resolution: 132,
  smooth: 2,
  colorSharpness: 60,
  material: { preset: 'soft' },
  parts: [
    // the domed top shell: an ellipsoid cut flat at its base
    { id: 'dome', shape: 'ellipsoid', center: [0, Y.domeBase, 0], radii: [R - 0.012, Y.domeH, R - 0.012], color: '#ffffff', zone: 'shell' },
    { id: 'dome-cut', op: 'intersect', shape: 'roundBox', center: [0, Y.domeBase + 0.5, 0], half: [1, 0.5, 1], round: 0, blend: 0.012 },
    // a faint brighter crown (colour only: sits inside the dome)
    { id: 'crown', shape: 'ellipsoid', center: [0, Y.domeBase + 0.11, 0], radii: [0.2, 0.06, 0.2], color: '#ffffff', zone: 'shell' },
    ...footRing('foot-hi', Y.footHi, R, 11, '#f3eeee'),
    // cream: a smooth band set back from the feet, bulging a touch
    { id: 'cream', shape: 'ellipsoid', center: [0, Y.cream, 0], radii: [R - 0.022, 0.046, R - 0.022], blend: 0.025, color: '#fffaf2', zone: 'cream' },
    { id: 'cream-bulge', shape: 'torus', center: [0, Y.cream, 0], major: R - 0.06, minor: 0.04, blend: 0.03, color: '#fffaf2', zone: 'cream' },
    ...footRing('foot-lo', Y.footLo, R - 0.005, 23, '#f3eeee'),
    // the bottom shell: flatter, a soft puck
    { id: 'bottom', shape: 'ellipsoid', center: [0, Y.botC, 0], radii: [R - 0.02, 0.07, R - 0.02], blend: 0.03, color: '#f7f4f4', zone: 'shell' },
    { id: 'bottom-rim', shape: 'torus', center: [0, Y.botC + 0.005, 0], major: R - 0.08, minor: 0.06, blend: 0.03, color: '#f7f4f4', zone: 'shell' },
  ],
};
out('macaron', macaron);

/* ---------- claw ---------- */
const PEACH = '#ffffff', TIP = '#fff3ea';
const claw = {
  name: 'crab-claw',
  notes: 'Palm + lower finger, pointing +X, up +Y; the wrist is at the origin. Tinted like the shell.',
  bounds: [[-0.1, -0.13, -0.11], [0.3, 0.13, 0.11]],
  resolution: 96,
  smooth: 2,
  colorSharpness: 70,
  material: { preset: 'soft' },
  parts: [
    { id: 'palm', shape: 'ellipsoid', center: [0.07, 0.0, 0], radii: [0.1, 0.085, 0.075], color: PEACH, zone: 'shell' },
    { id: 'wrist', shape: 'roundCone', a: [0.0, 0, 0], b: [0.06, 0, 0], ra: 0.045, rb: 0.07, blend: 0.03, color: PEACH, zone: 'shell' },
    { id: 'finger', shape: 'tube', points: [[0.12, -0.035, 0], [0.19, -0.03, 0], [0.235, 0.0, 0]], radii: [0.046, 0.034, 0.02], jointBlend: 0.03, blend: 0.035, color: PEACH, zone: 'shell' },
    { id: 'tip', shape: 'sphere', center: [0.232, 0.0, 0], radius: 0.022, blend: 0.01, color: TIP, zone: 'tip' },
    // sprinkles on the top of the palm (solid colours)
    { id: 's1', shape: 'roundCone', a: [0.035, 0.083, 0.02], b: [0.07, 0.083, 0.035], ra: 0.0085, rb: 0.0085, blend: 0.004, color: '#ff8fb3', solid: true, zone: 'deco' },
    { id: 's2', shape: 'roundCone', a: [0.085, 0.078, -0.03], b: [0.105, 0.071, -0.005], ra: 0.0085, rb: 0.0085, blend: 0.004, color: '#ffd45e', solid: true, zone: 'deco' },
    { id: 's3', shape: 'roundCone', a: [0.105, 0.07, 0.04], b: [0.125, 0.06, 0.02], ra: 0.0085, rb: 0.0085, blend: 0.004, color: '#7fdcb0', solid: true, zone: 'deco' },
  ],
};
out('claw', claw);

const finger = {
  name: 'crab-finger',
  notes: 'The moving (upper) finger: pivot at the origin, pointing +X, curling down to meet the lower one.',
  bounds: [[-0.06, -0.08, -0.07], [0.2, 0.07, 0.07]],
  resolution: 80,
  smooth: 2,
  colorSharpness: 70,
  material: { preset: 'soft' },
  parts: [
    { id: 'finger', shape: 'tube', points: [[0.0, 0.0, 0], [0.08, 0.012, 0], [0.135, -0.018, 0]], radii: [0.042, 0.033, 0.019], jointBlend: 0.03, color: PEACH, zone: 'shell' },
    { id: 'tip', shape: 'sphere', center: [0.133, -0.017, 0], radius: 0.021, blend: 0.01, color: TIP, zone: 'tip' },
  ],
};
out('finger', finger);

console.log('wrote macaron, claw, finger');
