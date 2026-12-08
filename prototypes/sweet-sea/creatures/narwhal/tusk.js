// tusk.js: the narwhal's tusk, a soft-serve twist of strawberry and vanilla (procedural).
// Built along +X from its root (0) to a rounded tip (LEN), two twisted lobes per turn: one
// strawberry, one vanilla, with soft grooves between them. A little waffle-cone collar hides the root.
// place(U) glues it to the deformed head each frame: the root and two nearby points go through the
// body's deform() twin, so it turns, nods and strokes with the head exactly.
//
// makeTusk() → { mesh, LEN, place(U), tip(out) (rest frame of the narwhal group, deformed),
//               along(t, ang, out) a point on the twist surface (t 0 root .. 1 tip), for the candy }
import * as THREE from 'three';
import { FACE, deform, pastel } from './material.js';

export const LEN = 0.33, R0 = 0.062;
const TURNS = 3.2, NU = 32, NV = 54;

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// radius of the bare cone along t (0..1) with a round tip
function coneR(t) {
  const r = R0 * (1 - 0.8 * t) * (1 - 0.06 * Math.sin(t * Math.PI));
  const tc = 0.93; // the last stretch closes in a soft dome
  return t > tc ? r * Math.sqrt(Math.max(0, 1 - ((t - tc) / (1 - tc)) ** 2)) : r;
}
const lobe = (ang, t) => Math.cos(2 * (ang - TURNS * Math.PI * 2 * t));

function buildTwist() {
  const pos = [], col = [], idx = [];
  const pink = new THREE.Color('#ff709e'), pinkHi = new THREE.Color('#ff9fbd');
  const van = new THREE.Color('#ffeac0'), vanHi = new THREE.Color('#fffaf0');
  const c = new THREE.Color(), c2 = new THREE.Color();
  for (let j = 0; j <= NV; j++) {
    const t = j / NV;
    for (let i = 0; i <= NU; i++) {
      const ang = (i / NU) * Math.PI * 2;
      const L = lobe(ang, t);
      const groove = Math.pow(0.5 + 0.5 * L, 0.7); // 1 on a lobe crest, 0 deep in a groove
      const r = coneR(t) * (0.84 + 0.2 * groove);
      pos.push(t * LEN, Math.cos(ang) * r, Math.sin(ang) * r);
      // which lobe: the twist phase (2 lobes per turn) picks strawberry or vanilla
      const ph = ang - TURNS * Math.PI * 2 * t;
      const which = sstep(-0.25, 0.25, Math.cos(ph));
      c.copy(van).lerp(vanHi, 0.5 * groove).lerp(c2.copy(pink).lerp(pinkHi, 0.45 * groove), which);
      c.multiplyScalar(0.84 + 0.16 * groove); // soft shade in the grooves
      col.push(c.r, c.g, c.b);
      if (i < NU && j < NV) { const a = j * (NU + 1) + i, b = a + NU + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// the waffle-cone collar: a short flared ring with a criss-cross waffle in its vertex colours
function buildCollar() {
  const pos = [], col = [], idx = [];
  const NA = 36, NL = 8;
  const waf = new THREE.Color('#f2c27f'), wafDeep = new THREE.Color('#d99a55'), c = new THREE.Color();
  for (let j = 0; j <= NL; j++) {
    const t = j / NL, x = -0.03 + t * 0.06;
    const r = R0 * (1.32 - 0.25 * t) + 0.012 * Math.sin(t * Math.PI);
    for (let i = 0; i <= NA; i++) {
      const a = (i / NA) * Math.PI * 2;
      pos.push(x, Math.cos(a) * r, Math.sin(a) * r);
      const grid = Math.max(Math.abs(Math.sin(a * 5 + t * 4)), Math.abs(Math.sin(a * 5 - t * 4)));
      c.copy(waf).lerp(wafDeep, sstep(0.85, 1, grid) * 0.8);
      col.push(c.r, c.g, c.b);
      if (i < NA && j < NL) { const p = j * (NA + 1) + i, q = p + NA + 1; idx.push(p, q, p + 1, p + 1, q, q + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function makeTusk() {
  const twist = buildTwist(), collar = buildCollar();
  // one geometry, one draw call
  const geo = new THREE.BufferGeometry();
  const n1 = twist.attributes.position.count;
  const merge = (name) => { const a = twist.attributes[name].array, b = collar.attributes[name].array; const o = new Float32Array(a.length + b.length); o.set(a); o.set(b, a.length); return new THREE.BufferAttribute(o, 3); };
  geo.setAttribute('position', merge('position'));
  geo.setAttribute('normal', merge('normal'));
  geo.setAttribute('color', merge('color'));
  geo.setIndex([...twist.index.array, ...Array.from(collar.index.array, (v) => v + n1)]);
  const mat = pastel(new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.25, sheen: 0.5, sheenColor: new THREE.Color('#ffffff'), envMapIntensity: 0.6,
  }), { glow: 0.2, key: 'tusk' });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const up0 = new THREE.Vector3(-FACE.tuskDir.y, FACE.tuskDir.x, 0);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4();
  function place(U) {
    deform(FACE.tuskBase, U, a);
    deform(p.copy(FACE.tuskBase).addScaledVector(FACE.tuskDir, 0.06), U, b);
    deform(p.copy(FACE.tuskBase).addScaledVector(up0, 0.06), U, c);
    X.subVectors(b, a).normalize();
    Y.subVectors(c, a); Y.addScaledVector(X, -Y.dot(X)).normalize();
    Z.crossVectors(X, Y);
    M.makeBasis(X, Y, Z).setPosition(a);
    mesh.matrix.copy(M); mesh.matrixAutoUpdate = false; mesh.matrixWorldNeedsUpdate = true;
  }
  const along = (t, ang, out) => out.set(t * LEN, Math.cos(ang) * coneR(t) * 1.05, Math.sin(ang) * coneR(t) * 1.05).applyMatrix4(mesh.matrix);
  return { mesh, LEN, place, tip: (out) => out.set(LEN, 0, 0).applyMatrix4(mesh.matrix), along };
}
