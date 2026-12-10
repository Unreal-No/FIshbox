// fins.js: the whale's long humpback flippers and its wide fluke (procedural), built in the body's rest
// frame so they share the body material and its deformation (material.js turns the flippers about
// their shoulders; the fluke rides the stroke wave). Each fin is a soft lens-section blade: blueberry
// on top, cheesecake cream underneath, with the humpback's scalloped edge (knobs along the flipper's
// leading edge, scallops and a notch along the fluke's trailing edge).
//
// makeFins() → BufferGeometry (position, normal, color, _zone: 3 flipper +Z, 4 flipper −Z, 5 fluke)
import * as THREE from 'three';
import { FACE } from './material.js';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const FLUKE_UNDER = new THREE.Color('#b9a8f0');
const TOP = new THREE.Color('#7a62d8'), TOP_TIP = new THREE.Color('#6a51d0'), UNDER = new THREE.Color('#fff2dc'), EDGE = new THREE.Color('#fff7ea');

/**
 * A blade swept along a centreline. frame(s) → {o: centre, C: chord dir (leading edge), N: blade normal (top)}
 * hcL(s), hcT(s): half chord toward the leading / trailing edge, th(s): half thickness.
 */
function blade(out, { NS, NA, frame, hcL, hcT, th, zone, edgeKnob, under = UNDER, full = 0.5 }) {
  const base = out.pos.length / 3;
  const c = new THREE.Color();
  for (let i = 0; i <= NS; i++) {
    const s = i / NS;
    const { o, C, N } = frame(s);
    for (let j = 0; j < NA; j++) {
      const a = (j / NA) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const hc = ca > 0 ? hcL(s) : hcT(s);
      // lens section, a touch fuller toward the leading edge (full < 0.5: a plumper, rounder rim)
      const t = th(s) * Math.pow(Math.max(0, 1 - ca * ca), full) * (1 + 0.25 * ca);
      out.pos.push(o.x + C.x * hc * ca + N.x * t * Math.sign(sa), o.y + C.y * hc * ca + N.y * t * Math.sign(sa), o.z + C.z * hc * ca + N.z * t * Math.sign(sa));
      // top blueberry, underside cream, a cream rim right at the edge
      const top = sstep(-0.35, 0.35, sa);
      c.copy(under).lerp(c.clone().copy(TOP).lerp(TOP_TIP, s), top);
      const rim = 1 - sstep(0.0, 0.32, Math.abs(sa));
      c.lerp(EDGE, rim * (edgeKnob ? edgeKnob(s, ca) : 0.4));
      out.col.push(c.r, c.g, c.b);
      out.zone.push(zone);
    }
  }
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NA; j++) {
      const a = base + i * NA + j, b = base + i * NA + (j + 1) % NA, d = a + NA, e = b + NA;
      out.idx.push(a, b, d, b, e, d);
    }
  }
  // close the tip with a fan to its centre
  const tipC = out.pos.length / 3;
  const f = frame(1);
  out.pos.push(f.o.x, f.o.y, f.o.z); out.col.push(TOP_TIP.r, TOP_TIP.g, TOP_TIP.b); out.zone.push(zone);
  const last = base + NS * NA;
  for (let j = 0; j < NA; j++) out.idx.push(last + j, last + (j + 1) % NA, tipC);
}

function flipper(out, side) {
  const L = 0.4;
  const H = FACE.hingeL.clone(); H.z *= side;
  const D = new THREE.Vector3(-0.4, -0.8, 0.45 * side).normalize(); // down, out and back
  const C0 = new THREE.Vector3(1, 0, 0).addScaledVector(D, -D.x).normalize();
  const N0 = new THREE.Vector3().crossVectors(C0, D).normalize();
  if (N0.z * side < 0) N0.negate(); // the blueberry side faces out, the cream side faces the body
  const o = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
  const frame = (s) => {
    // a gentle backward curve along the span, the tip curling slightly up
    o.copy(H).addScaledVector(D, -0.04 + L * s).addScaledVector(C0, -0.09 * s * s).addScaledVector(N0, 0.03 * s * s);
    const tw = -(0.45 - 0.2 * s); // the blade turns its face a little forward (the same on both sides: they mirror)
    C.copy(C0).multiplyScalar(Math.cos(tw)).addScaledVector(N0, Math.sin(tw));
    N.copy(N0).multiplyScalar(Math.cos(tw)).addScaledVector(C0, -Math.sin(tw));
    return { o, C, N };
  };
  const tipRound = (s) => (s > 0.72 ? Math.sqrt(Math.max(0, 1 - ((s - 0.72) / 0.28) ** 2)) : 1);
  const knobs = (s) => 1 + 0.16 * Math.pow(Math.abs(Math.sin(s * Math.PI * 4.6)), 0.7) * sstep(0.12, 0.3, s) * (1 - sstep(0.86, 0.98, s));
  blade(out, {
    NS: 30, NA: 18, frame, zone: side > 0 ? 3 : 4,
    hcL: (s) => 0.14 * (1 - 0.2 * s) * (0.75 + 0.25 * sstep(0, 0.3, s)) * tipRound(s) * knobs(s) + 0.004,
    hcT: (s) => 0.115 * (1 - 0.25 * s) * (0.7 + 0.3 * sstep(0, 0.3, s)) * tipRound(s) + 0.004,
    th: (s) => 0.04 * (1 - 0.5 * s) * (0.35 + 0.65 * tipRound(s)) + 0.004, full: 0.42,
    edgeKnob: (s, ca) => (ca > 0 ? 0.9 : 0.35),
  });
}

function fluke(out, side) {
  const root = new THREE.Vector3(-0.67, 0.095, 0);
  const o = new THREE.Vector3(), C = new THREE.Vector3(1, 0, 0), N = new THREE.Vector3(0, 1, 0);
  const SPAN = 0.33;
  const frame = (s) => {
    // swept back, the tips lifting a little (a soft upward smile)
    o.set(root.x - 0.12 * s - 0.2 * s * s, root.y + 0.08 * s + 0.18 * s * s, side * (0.02 + SPAN * s * 0.94));
    C.set(Math.cos(0.7 * s), 0, -side * Math.sin(0.7 * s)); // the chord turns as the leading edge sweeps
    const dih = Math.atan((0.08 + 0.36 * s) / (SPAN * 0.94)); // the blade tilts with the upturned tips
    N.set(0, Math.cos(dih), -side * Math.sin(dih)); N.addScaledVector(C, -N.dot(C)).normalize();
    return { o, C, N };
  };
  const tipRound = (s) => (s > 0.72 ? Math.sqrt(Math.max(0, 1 - ((s - 0.72) / 0.28) ** 2)) : 1);
  // the trailing edge: a notch at the middle, soft scallops toward the tips
  const scallop = (s) => 1 + 0.12 * Math.pow(Math.abs(Math.sin(s * Math.PI * 3.2)), 0.8) * sstep(0.2, 0.4, s);
  blade(out, {
    NS: 26, NA: 16, frame, zone: 5, under: FLUKE_UNDER,
    hcL: (s) => 0.1 * (1 - 0.25 * s) * tipRound(s) + 0.004,
    hcT: (s) => 0.16 * (1 - 0.4 * s) * tipRound(s) * scallop(s) * (0.45 + 0.55 * sstep(0.0, 0.22, s)) + 0.004,
    // a plump, soft fluke: thick at the root where it grows out of the tail stock, rounded rims
    th: (s) => 0.058 * (1 - 0.5 * s) * (0.45 + 0.55 * tipRound(s)) + 0.005, full: 0.36,
    edgeKnob: (s, ca) => (ca < 0 ? 0.75 : 0.3),
  });
}

export function makeFins() {
  const out = { pos: [], col: [], zone: [], idx: [] };
  flipper(out, 1);
  // the −Z flipper: built the same way (its own frame mirrors through `side`)
  const n0 = out.idx.length;
  flipper(out, -1);
  // mirrored frames flip the winding: swap to keep the outside facing out
  for (let i = n0; i < out.idx.length; i += 3) { const t = out.idx[i + 1]; out.idx[i + 1] = out.idx[i + 2]; out.idx[i + 2] = t; }
  fluke(out, 1);
  const n1 = out.idx.length;
  fluke(out, -1);
  for (let i = n1; i < out.idx.length; i += 3) { const t = out.idx[i + 1]; out.idx[i + 1] = out.idx[i + 2]; out.idx[i + 2] = t; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
  g.setAttribute('_zone', new THREE.Float32BufferAttribute(out.zone, 1));
  g.setIndex(out.idx);
  g.computeVertexNormals();
  return g;
}
