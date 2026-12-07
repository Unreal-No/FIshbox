// home.js: the crab's home, a little tower of macarons on a porcelain dessert plate.
// Three macarons (pistachio, lavender, lemon) are stacked a little off-true, each turned a bit, so
// it looks hand-stacked; the crab itself sits on top as the fourth (peach) one.
// The stack is springy: every layer sways on its own spring driven by the one below, so a bump
// (the crab jumping off or landing, a click) runs up the tower as a soft wobble and settles.
//
// API
//   makeHome(macaronGeo) → { group, pick, seat(out) → world point the crab sits on, bump(a), update(dt, {crabHome}) }
import * as THREE from 'three';
import { PALETTE, tintedMaterial, shadowMesh, gauss } from './materials.js';

export const MAC = { scale: 0.76, h: 0.437 * 0.76, plateH: 0.055 };
const LAYERS = [
  { off: [0.0, 0.0], rot: 0.3 },
  { off: [0.025, -0.01], rot: 1.4 },
  { off: [-0.02, 0.012], rot: 2.6 },
];

export function makeHome(macGeo) {
  const group = new THREE.Group(); group.name = 'crab-home';
  const body = new THREE.Group(); group.add(body);

  /* plate: a shallow porcelain dish with a raised, pastel-pink rim */
  const prof = [[0, 0.0], [0.38, 0.0], [0.42, 0.012], [0.44, 0.028], [0.5, 0.036], [0.565, 0.05], [0.585, 0.058], [0.59, 0.066], [0.578, 0.07], [0.55, 0.062], [0.47, 0.046], [0.38, 0.04], [0, 0.04]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const plateGeo = new THREE.LatheGeometry(prof, 72);
  const col = [], pos = plateGeo.attributes.position, rimC = new THREE.Color('#ffc3d3'), white = new THREE.Color('#fffaf6'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) { const r = Math.hypot(pos.getX(i), pos.getZ(i)); c.copy(white).lerp(rimC, THREE.MathUtils.smoothstep(r, 0.5, 0.56)); col.push(c.r, c.g, c.b); }
  plateGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const plate = new THREE.Mesh(plateGeo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.2, envMapIntensity: 0.7, emissive: '#fff4f4', emissiveIntensity: 0.08 }));
  plate.name = 'plate';
  body.add(plate);

  /* the stack */
  const mat = tintedMaterial({ zoneMix: [1, 0.28, 0, 0], glow: 0.17 });
  const stack = new THREE.InstancedMesh(macGeo, mat, LAYERS.length);
  stack.name = 'macarons';
  LAYERS.forEach((_, i) => stack.setColorAt(i, new THREE.Color(PALETTE.tower[i])));
  stack.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  body.add(stack);

  /* a few sugar pearls on the plate */
  const pearls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshPhysicalMaterial({ color: '#fffaf7', roughness: 0.15, clearcoat: 1, envMapIntensity: 1.1, emissive: '#fff0f6', emissiveIntensity: 0.12 }), 5);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  [[0.43, 0.2, 0.024], [0.47, 0.05, 0.018], [-0.45, 0.16, 0.021], [0.2, 0.43, 0.02], [-0.25, 0.4, 0.017]].forEach(([x, z, r], i) => {
    pearls.setMatrixAt(i, m4.compose(new THREE.Vector3(x, 0.04 + r * 0.8, z), q, new THREE.Vector3(r, r, r)));
    pearls.setColorAt(i, new THREE.Color(['#fffaf7', '#ffd6e2', '#fffaf7', '#e5dcff', '#fff1c9'][i]));
  });
  body.add(pearls);

  /* shadow */
  const shadow = shadowMesh(2.0, 1.5, (g, w, h) => {
    const u = w / 2.0;
    gauss(g, w / 2 + 0.12 * u, h / 2 - 0.08 * u, 0.85 * u, 0.62 * u, 0.24, '28,36,78', 0.5);
    gauss(g, w / 2 + 0.03 * u, h / 2 - 0.02 * u, 0.64 * u, 0.5 * u, 0.4, '22,28,64', 0.6);
  });
  shadow.position.y = 0.003;
  group.add(shadow);

  // springs: the whole stack squashes; each layer sways (x, z) on its own spring, driven by the
  // layer below, so a bump travels up the tower
  const sq = { s: 1, v: 0 };
  const sway = LAYERS.map(() => ({ x: 0, vx: 0, z: 0, vz: 0 }));
  const top = { x: 0, z: 0, y: 0 };
  const W0 = 2 * Math.PI * 2.4, WL = 2 * Math.PI * 3.0;

  function layout() {
    let y = MAC.plateH * sq.s, ax = 0, az = 0, ox = 0, oz = 0;
    for (let i = 0; i < LAYERS.length; i++) {
      const L = LAYERS[i], sw = sway[i];
      ax += sw.x; az += sw.z; // accumulated lean (radians)
      ox += L.off[0] + Math.sin(ax) * MAC.h * 0.5; oz += L.off[1] + Math.sin(az) * MAC.h * 0.5;
      q.setFromEuler(new THREE.Euler(az, L.rot, -ax, 'XYZ'));
      const sy = MAC.scale * sq.s, sxz = MAC.scale / Math.sqrt(sq.s);
      stack.setMatrixAt(i, m4.compose(new THREE.Vector3(ox, y, oz), q, new THREE.Vector3(sxz, sy, sxz)));
      ox += Math.sin(ax) * MAC.h * 0.5; oz += Math.sin(az) * MAC.h * 0.5;
      y += MAC.h * sq.s * Math.cos(Math.hypot(ax, az)) - 0.012;
    }
    top.x = ox; top.z = oz; top.y = y; top.ax = ax; top.az = az;
    stack.instanceMatrix.needsUpdate = true;
  }
  layout();

  return {
    group, pick: group, top,
    /** world point the crab's root sits on (top of the stack), follows the wobble */
    seat(out) { group.updateMatrixWorld(); return out.set(top.x, top.y - 0.03, top.z).applyMatrix4(group.matrixWorld); },
    bump(a) {
      sq.v -= a * 0.7;
      const ang = Math.random() * Math.PI * 2;
      sway[0].vx += Math.cos(ang) * 0.35 * a; sway[0].vz += Math.sin(ang) * 0.2 * a;
    },
    update(dt, { crabHome = false } = {}) {
      const rest = 1 - (crabHome ? 0.012 : 0);
      for (let n = Math.ceil(dt / (1 / 240)), h = dt / n; n > 0; n--) {
        sq.v += (-(sq.s - rest) * W0 * W0 - sq.v * 2 * 0.35 * W0) * h; sq.s += sq.v * h;
        for (let i = 0; i < sway.length; i++) {
          const sw = sway[i], below = i ? sway[i - 1] : null;
          // each layer is pulled straight by its spring and pushed by the sway of the one below
          const ax = -sw.x * WL * WL - sw.vx * 2 * 0.2 * WL - (below ? below.vx * 9 : 0);
          const az = -sw.z * WL * WL - sw.vz * 2 * 0.2 * WL - (below ? below.vz * 9 : 0);
          sw.vx += ax * h; sw.x += sw.vx * h; sw.vz += az * h; sw.z += sw.vz * h;
        }
      }
      sq.s = THREE.MathUtils.clamp(sq.s, 0.85, 1.12);
      for (const sw of sway) { sw.x = THREE.MathUtils.clamp(sw.x, -0.09, 0.09); sw.z = THREE.MathUtils.clamp(sw.z, -0.09, 0.09); }
      layout();
    },
  };
}
