// dorayaki.js: the otter's snack and its home.
// - dorayakiGeometry(): one dorayaki at unit radius (two golden pancakes round a glossy red-bean
//   filling), vertex coloured, axis +Y, about 0.69 tall. Shared by the snack it holds and the stack.
// - dorayakiMaterial(): a toasty glaze with a deeper browned crown and a little branded paw print.
// - makeHome(): a little honey-wood tray carrying a stack of two dorayaki and a small one beside it.
//   The otter lies on its back on top of the stack. { group, top, bump(amount), update(dt, s) }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = THREE.MathUtils.clamp;

// a lathe profile with a colour per profile point
function lathe(pts, cols, seg) {
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  const P = g.attributes.position, c = new Float32Array(P.count * 3);
  const col = cols.map((h) => new THREE.Color(h));
  // colour each vertex from the profile point it was made from (nearest in (radius, height))
  for (let i = 0; i < P.count; i++) {
    const r = Math.hypot(P.getX(i), P.getZ(i)), y = P.getY(i);
    let bj = 0, bd = Infinity;
    pts.forEach(([pr, py], j) => { const d = (pr - r) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; bj = j; } });
    col[bj].toArray(c, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

export function dorayakiGeometry(seg = 24) {
  // the top pancake from its underside (on the filling) out over the rim to the crown
  const top = [[0, 0.045], [0.62, 0.045], [0.86, 0.052], [0.95, 0.075], [0.995, 0.115], [0.99, 0.16], [0.95, 0.215], [0.84, 0.265], [0.62, 0.3], [0.32, 0.318], [0, 0.322]];
  const topC = ['#f4dd9c', '#f4dd9c', '#f6dc94', '#f8de92', '#f7d98a', '#efc672', '#d38e3e', '#b8692a', '#a85a24', '#9e5221', '#9a4f20'];
  const bot = top.map(([r, y]) => [r, -y]).reverse();
  const botC = topC.slice().reverse();
  const fill = [[0, -0.062], [0.78, -0.062], [0.875, -0.04], [0.905, 0], [0.875, 0.04], [0.78, 0.062], [0, 0.062]];
  const fillC = ['#4a1822', '#56202a', '#682a35', '#74323c', '#682a35', '#56202a', '#4a1822'];
  const g = mergeGeometries([lathe(bot, botC, seg), lathe(fill, fillC, seg), lathe(top, topC, seg)]);
  g.computeVertexNormals();
  return g;
}

export function dorayakiMaterial() {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.35, envMapIntensity: 0.45,
  });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // a branded paw print on each crown: a pad and three toe beans, softly toasted in
        vec2 q = vDP.xz;
        float crown = smoothstep(0.24, 0.29, abs(vDP.y));
        float pad = length((q - vec2(0.0, -0.08)) * vec2(1.0, 1.25)) - 0.17;
        float toes = min(min(length(q - vec2(-0.2, 0.15)), length(q - vec2(0.0, 0.24))), length(q - vec2(0.2, 0.15))) - 0.075;
        float paw = 1.0 - smoothstep(0.0, 0.035, min(pad, toes));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.55, 0.5), paw * crown * 0.8);
        // a crumb-fine toast mottling on the crown
        float n = fract(sin(dot(floor(q * 38.0), vec2(12.9898, 78.233))) * 43758.5453);
        diffuseColor.rgb *= 1.0 - 0.05 * crown * n;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.08;');
  };
  m.customProgramCacheKey = () => 'otter-dorayaki';
  return m;
}

/* ---------- home: honey-wood tray + dorayaki stack ---------- */
function roundRect(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function paint(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) c.toArray(a, i);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

const TRAY_W = 1.18, TRAY_D = 0.62, TRAY_H = 0.05, RIM_H = 0.05;
const DORA_R = 0.4, DORA_HALF = 0.322; // (unit geometry half height)
export const SEAT_Y = TRAY_H + RIM_H * 0.2 + 2 * 2 * DORA_HALF * DORA_R; // top of the stack

export function makeHome() {
  const group = new THREE.Group(); group.name = 'otter-home';
  const bob = new THREE.Group(); group.add(bob);

  // tray: a thick rounded slab and a low rim, bevelled soft
  const slab = new THREE.ExtrudeGeometry(roundRect(TRAY_W, TRAY_D, 0.14), { depth: TRAY_H - 0.024, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.014, bevelSegments: 2, curveSegments: 6 });
  slab.rotateX(-Math.PI / 2); slab.translate(0, 0.012, 0);
  const ring = roundRect(TRAY_W - 0.004, TRAY_D - 0.004, 0.14);
  const hole = roundRect(TRAY_W - 0.07, TRAY_D - 0.07, 0.11);
  ring.holes.push(new THREE.Path(hole.getPoints(6)));
  const rim = new THREE.ExtrudeGeometry(ring, { depth: RIM_H - 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.008, bevelSegments: 2, curveSegments: 6 });
  rim.rotateX(-Math.PI / 2); rim.translate(0, TRAY_H, 0);
  const tray = new THREE.Mesh(mergeGeometries([paint(slab, '#e3ae74'), paint(rim, '#d89b5f')]), woodMaterial());
  tray.geometry.computeVertexNormals();
  bob.add(tray);

  // the stack: two big dorayaki, a small one leaning beside (one instanced mesh)
  const doraGeo = dorayakiGeometry(24);
  const stack = new THREE.InstancedMesh(doraGeo, dorayakiMaterial(), 3);
  stack.frustumCulled = false;
  const layout = [
    { p: [-0.04, TRAY_H + DORA_HALF * DORA_R, 0.0], r: [0, 0.3, 0.0], s: DORA_R },
    { p: [-0.02, TRAY_H + 3 * DORA_HALF * DORA_R - 0.012, 0.01], r: [0.03, 1.4, -0.025], s: DORA_R * 0.98 },
    { p: [0.44, TRAY_H + DORA_HALF * 0.2 + 0.05, 0.08], r: [0.35, 0.6, 0.55], s: 0.2 },
  ];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  layout.forEach((L, i) => stack.setMatrixAt(i, m4.compose(v.fromArray(L.p), q.setFromEuler(e.set(...L.r)), sc.setScalar(L.s))));
  bob.add(stack);

  // squash-and-settle when the otter lands or pushes off
  let sq = 0, sqV = 0;
  return {
    group, top: SEAT_Y,
    get squash() { return 1 + sq; },
    bump(a = 1) { sqV -= 1.6 * a; },
    update(dt) {
      dt = Math.min(dt, 0.05);
      sqV += (-sq * 140 - sqV * 9) * dt; sq += sqV * dt;
      sq = clamp(sq, -0.12, 0.12);
      bob.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    },
  };
}

function woodMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.35, envMapIntensity: 0.5 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // soft honey-wood grain running along the tray
        float g = sin(vWP.z * 46.0 + 3.0 * sin(vWP.x * 5.0) + 1.5 * sin(vWP.x * 13.0 + vWP.z * 9.0));
        diffuseColor.rgb *= 0.95 + 0.05 * g;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.07;');
  };
  m.customProgramCacheKey = () => 'otter-wood';
  return m;
}
