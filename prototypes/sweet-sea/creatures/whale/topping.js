// topping.js: the little blueberry-compote swirl and three blueberries on top of the whale's head
// (procedural, one mesh). The swirl is a soft glossy dollop of compote with a twisting ridge; each
// berry is dusted with a pale bloom and has the five-pointed crown of a real blueberry.
// place(U) glues it to the deformed head each frame (three points through deform(), like a decal).
//
// makeTopping() → { mesh, place(U), wobble(a) }
import * as THREE from 'three';
import { FACE, deform, pastel } from './material.js';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

function pushGeo(acc, g, colorAt) {
  const P = g.attributes.position, base = acc.pos.length / 3;
  const c = new THREE.Color();
  for (let i = 0; i < P.count; i++) {
    acc.pos.push(P.getX(i), P.getY(i), P.getZ(i));
    colorAt(P.getX(i), P.getY(i), P.getZ(i), c, i);
    acc.col.push(c.r, c.g, c.b);
  }
  for (const v of g.index.array) acc.idx.push(v + base);
}

// a dollop of compote: a low swirl that twists up to a soft curled tip
function compote(acc) {
  const g = new THREE.SphereGeometry(1, 36, 18);
  const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const ang = Math.atan2(z, x), h = Math.max(0, y);
    const ridge = 0.12 * Math.sin(ang * 1 + h * 9.0) * sstep(0.05, 0.6, h); // a spiral ridge
    const r = (1 + ridge) * (1 - 0.55 * h * h) * (y < 0 ? 1 : 1);
    x *= r * 0.1; z *= r * 0.1;
    y = y < 0 ? y * 0.012 : y * 0.06 + 0.035 * Math.pow(h, 3);
    // the tip curls over
    x += 0.02 * Math.pow(h, 3);
    P.setXYZ(i, x, y, z);
  }
  const deep = new THREE.Color('#4a2797'), mid = new THREE.Color('#6a3fbf'), hi = new THREE.Color('#9d74e6');
  pushGeo(acc, g, (x, y, z, c) => {
    const k = sstep(0.0, 0.07, y);
    c.copy(deep).lerp(mid, k).lerp(hi, 0.35 * sstep(0.055, 0.09, y));
  });
}

function berry(acc, cx, cy, cz, r, seed) {
  const g = new THREE.SphereGeometry(1, 22, 16);
  const P = g.attributes.position;
  const crown = [];
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    // a slightly squat berry with a sunken crown on top; the crown's five points stand up round it
    const ang = Math.atan2(z, x);
    const top = sstep(0.55, 0.95, y);
    const star = Math.pow(Math.abs(Math.cos(ang * 2.5)), 6);
    const rr = 1 - 0.18 * sstep(0.82, 1, y) + 0.08 * top * star * (1 - sstep(0.93, 1, y));
    crown.push(top * (0.4 + 0.6 * star));
    P.setXYZ(i, cx + x * r * rr * 1.04, cy + y * r * 0.9 * rr, cz + z * r * rr * 1.04);
  }
  const blue = new THREE.Color('#2c2d86'), bloom = new THREE.Color('#6d74c4'), dark = new THREE.Color('#1a1448');
  pushGeo(acc, g, (x, y, z, c, i) => {
    const n = hash3(Math.floor(x * 300) + seed, Math.floor(y * 300), Math.floor(z * 300));
    c.copy(blue).lerp(bloom, 0.18 + 0.22 * n);
    c.lerp(dark, 0.85 * crown[i]);
  });
}

export function makeTopping() {
  const acc = { pos: [], col: [], idx: [] };
  compote(acc);
  berry(acc, 0.06, 0.035, 0.035, 0.046, 1);
  berry(acc, -0.055, 0.03, 0.05, 0.042, 2);
  berry(acc, 0.005, 0.055, -0.06, 0.044, 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(acc.col, 3));
  g.setIndex(acc.idx);
  g.computeVertexNormals();
  const mat = pastel(new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15, envMapIntensity: 0.7,
  }), { glow: 0.08, knee: 0.7, sat: 1.25, key: 'topping' });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;

  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4(), S = new THREE.Matrix4();
  const wob = { x: 0, v: 0 };
  function place(U, dt = 1 / 60) {
    deform(FACE.crown, U, a);
    deform(p.copy(FACE.crown).setX(FACE.crown.x + 0.06), U, b);
    deform(p.copy(FACE.crown).setZ(0.06), U, c);
    X.subVectors(b, a).normalize();
    Z.subVectors(c, a); Z.addScaledVector(X, -Z.dot(X)).normalize();
    Y.crossVectors(Z, X);
    // a little jelly wobble of the swirl (squash on Y)
    wob.v += (-wob.x * 260 - wob.v * 9) * dt; wob.x += wob.v * dt;
    const sq = 1 + THREE.MathUtils.clamp(wob.x, -0.3, 0.3);
    M.makeBasis(X, Y, Z).setPosition(a.addScaledVector(Y, -0.012));
    S.makeScale(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    mesh.matrix.copy(M).multiply(S);
    mesh.matrixWorldNeedsUpdate = true;
  }
  return { mesh, place, wobble: (amt) => { wob.v += amt; } };
}
