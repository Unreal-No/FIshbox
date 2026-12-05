// Glow-frill fish v2 (style C): plump soft-pink body with subsurface glow and a creamy belly,
// chiffon-like layered membranes (ruffled, lit, finely striated), a flowing veil tail, hand-like
// pectoral fins, a glossy eye with iris and highlight, and pearl bulbs on fine curved stalks.
// Local frame: forward +X, dorsal +Y, flank toward ±Z. Nose at x = +0.85, tail root at x = -0.85.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Glider } from './swim.js';

export const FISH_PRESETS = [
  { id: 'pink', name: 'ชมพู', base: '#f8bfd4', belly: '#fff0ea', core: '#ffc6a6', rim: '#d5c4ff',
    root: '#fcd3e3', frill: '#f3e6f7', edge: '#e08fc4', bulb: '#fff3ea' },
  { id: 'peach', name: 'พีช', base: '#ffc3b6', belly: '#fff5ea', core: '#ffd09a', rim: '#ffc9e4',
    root: '#ffd6c9', frill: '#fff0ea', edge: '#ec9a84', bulb: '#fff7e2' },
  { id: 'lavender', name: 'ลาเวนเดอร์', base: '#d6bdf6', belly: '#f8efff', core: '#f6c6ea', rim: '#9fc6ff',
    root: '#ead6fb', frill: '#ece9ff', edge: '#ae90ec', bulb: '#f4f1ff' },
];

const X0 = 0.9, LEN = 2.0;
const xOf = (t) => X0 - LEN * t;
/** Body cross-section at t (0 nose .. 1 tail root): vertical/horizontal half-sizes and centre-line. */
function prof(t) {
  // domed head (widest ~a quarter back), then a long narrowing tail stalk
  const ry = 0.9 * Math.pow(t, 0.4) * Math.pow(1 - t, 1.15) + 0.055 + 0.02 * t;
  return { ry, rz: 0.72 * ry + 0.008, yc: 0.09 * Math.sin(Math.PI * Math.min(t * 1.6, 1)) - 0.05 * t };
}
/** Point on the body surface; angle 0 = top, π/2 = +z flank, π = belly. */
function surf(t, ang, inset = 1) {
  const { ry, rz, yc } = prof(t);
  const c = Math.cos(ang);
  return [xOf(t), yc + ry * c * (c < 0 ? 0.88 : 1) * inset, rz * Math.sin(ang) * inset];
}

const WAVE = /* glsl */ `
  uniform float uTime, uSwim, uAmp;
  float bodyWave(float t){
    float tc = clamp(t, 0.0, 1.5);
    return uAmp * pow(tc, 1.4) * sin(uSwim - t * 5.0) + 0.045 * sin(uSwim + 1.4) * (1.0 - clamp(t, 0.0, 1.0));
  }
  float hash3(vec3 p){ return fract(sin(dot(p, vec3(17.1, 113.7, 59.3))) * 43758.5453); }
  float vnoise(vec3 p){
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float n000 = hash3(i), n100 = hash3(i + vec3(1,0,0)), n010 = hash3(i + vec3(0,1,0)), n110 = hash3(i + vec3(1,1,0));
    float n001 = hash3(i + vec3(0,0,1)), n101 = hash3(i + vec3(1,0,1)), n011 = hash3(i + vec3(0,1,1)), n111 = hash3(i + vec3(1,1,1));
    return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y), mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
  }
`;

/* ---------------- body ---------------- */
const BODY_VERT = /* glsl */ `
  ${WAVE}
  attribute float aT;
  varying vec3 vN, vV, vNl, vLp;
  varying float vT;
  void main(){
    vec3 p = position;
    p.z += bodyWave(aT);
    vNl = normal; vLp = position; vT = aT;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const BODY_FRAG = /* glsl */ `
  ${WAVE}
  uniform vec3 uBase, uBelly, uCore, uRim;
  varying vec3 vN, vV, vNl, vLp;
  varying float vT;
  void main(){
    vec3 n = normalize(vN), v = normalize(vV);
    vec3 L = normalize(vec3(-0.4, 0.75, 0.55)), F = normalize(vec3(0.5, -0.6, 0.35));
    float wrap = (dot(n, L) + 0.6) / 1.6;
    float fill = max(dot(n, F), 0.0) * 0.18;
    float ndv = max(dot(n, v), 0.0);
    float fres = pow(1.0 - ndv, 2.4);
    float belly = smoothstep(0.15, -0.75, normalize(vNl).y);
    vec3 albedo = mix(uBase, uBelly, belly * 0.85);
    albedo *= 0.98 + 0.04 * vnoise(vLp * 7.0);
    // light scattering through the thin, plump body: a warm glow toward the edges
    float sss = pow(clamp(dot(v, -L) * 0.5 + 0.5, 0.0, 1.0), 2.0) * 0.22 + pow(1.0 - ndv, 1.5) * 0.22;
    vec3 col = albedo * (wrap * 0.55 + fill + 0.42) + uCore * sss * 1.3;
    // light glowing through the thin belly and tail
    col += uCore * (0.12 + 0.3 * belly + 0.35 * smoothstep(0.45, 1.0, vT)) * (0.6 + 0.4 * ndv);
    col += uCore * pow(ndv, 2.0) * 0.18;           // warm glow from inside
    col = mix(col, uRim, fres * 0.5);
    vec3 h = normalize(L + v);
    float nh = max(dot(n, h), 0.0);
    col += vec3(1.0) * (pow(nh, 8.0) * 0.07 + pow(nh, 60.0) * 0.1);
    // small mouth crease at the front of the head
    float mouth = smoothstep(0.76, 0.86, vLp.x) * (1.0 - smoothstep(0.0, 0.02, abs(vLp.y - (vLp.x - 0.88) * 0.4 + 0.0))) * smoothstep(0.04, 0.12, abs(vLp.z) + 0.05);
    col = mix(col, uBase * 0.55, mouth * 0.7);
    float a = 1.0 - pow(1.0 - ndv, 3.0) * 0.45;       // translucent edges
    gl_FragColor = vec4(col * a, a);
  }
`;
const EYE_FRAG = /* glsl */ `
  varying vec3 vN, vV, vNl, vLp;
  uniform vec3 uEyeC;
  void main(){
    vec3 n = normalize(vN), v = normalize(vV);
    vec3 ln = normalize(vLp - vec3(uEyeC.xy, sign(vLp.z) * uEyeC.z));
    float f = dot(ln, normalize(vec3(0.25, 0.1, sign(vLp.z))));
    vec3 col = vec3(0.17, 0.08, 0.26);                                  // dark plum
    col = mix(col, vec3(0.42, 0.24, 0.62), smoothstep(0.55, 0.7, f));    // violet iris ring
    col = mix(col, vec3(0.03, 0.02, 0.05), smoothstep(0.82, 0.88, f));   // pupil
    vec3 L = normalize(vec3(-0.4, 0.75, 0.55));
    float nh = max(dot(n, normalize(L + v)), 0.0);
    col *= 0.7 + 0.3 * max(dot(n, L), 0.0);
    col += vec3(1.0) * (pow(nh, 260.0) * 2.2 + pow(nh, 40.0) * 0.15);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/* ---------------- membranes, stalks, bulbs ---------------- */
const FAN = /* glsl */ `
  ${WAVE}
  uniform float uHand;
  attribute vec3 aP, aTan, aDir;
  attribute vec4 aParam;   // a (across 0..1), r (out 0..1), seed, attach t
  attribute vec3 aDims;    // length, base width, extra width
  attribute float aExt;    // stalk extension beyond the edge
  vec3 fanAt(float a, float r){
    float seed = aParam.z, tA = aParam.w;
    vec3 T = normalize(aTan), D = normalize(aDir), N = normalize(cross(T, D));
    float len = aDims.x;
    float across = 2.0 * a - 1.0;
    float reach = r * (1.0 - 0.3 * across * across);
    if (uHand > 0.5) reach *= 0.9 + 0.1 * cos(across * 3.14159 * 2.5);    // soft finger lobes
    float width = aDims.y + aDims.z * sin(min(r, 1.0) * 2.3);
    vec3 p = aP + T * (across * 0.5 * width) + D * (reach * len);
    // chiffon ruffles: two frequencies, growing toward the edge, slowly drifting
    float rf = pow(r, 1.4);
    float ruf = sin(a * 9.0 + seed * 6.28 + uTime * 1.6) * 0.6 + sin(a * 17.0 - uTime * 2.3 + seed * 3.0) * 0.25;
    p += N * rf * len * 0.17 * ruf * (1.0 - uHand * 0.7);
    // flutter wave travelling outward
    p += N * len * 0.08 * r * sin(uTime * 3.0 - r * 4.0 + seed * 9.0);
    if (aExt > 0.0) {
      vec3 E = normalize(D + T * across * 0.6 + N * 0.4 * sin(seed * 31.0));
      float bend = sin(seed * 23.0) * 2.5;
      p += E * aExt + N * (0.03 * sin(uTime * 2.2 + seed * 17.0) * 4.0 + bend) * aExt * aExt * 2.0 + vec3(0.0, -0.3, 0.0) * aExt * aExt;
      p += cross(E, N) * sin(aExt * 38.0 + seed * 12.0 + uTime * 1.5) * 0.018 * smoothstep(0.0, 0.05, aExt);   // curls
    }
    p.z += bodyWave(tA + reach * len * 0.35 + aExt * 0.5);
    return p;
  }
`;
const FRILL_VERT = /* glsl */ `
  ${FAN}
  varying float vA, vR;
  varying vec3 vN, vV;
  void main(){
    float a = aParam.x, r = aParam.y;
    vec3 p = fanAt(a, r);
    vec3 pa = fanAt(a + 0.01, r), pr = fanAt(a, r + 0.01);
    vec3 nl = normalize(cross(pa - p, pr - p));
    vA = a; vR = r;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * nl); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRILL_FRAG = /* glsl */ `
  uniform vec3 uRoot, uFrill, uEdge;
  uniform float uHand;
  varying float vA, vR;
  varying vec3 vN, vV;
  void main(){
    vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
    vec3 v = normalize(vV);
    float ndv = abs(dot(n, v));
    float fres = pow(1.0 - ndv, 2.0);
    vec3 L = normalize(vec3(-0.4, 0.75, 0.55));
    float lit = 0.72 + 0.38 * abs(dot(n, L));
    float spec = pow(max(dot(reflect(-L, n), v), 0.0), 22.0) * 0.4;
    vec3 base = mix(uRoot, uFrill, smoothstep(0.1, 0.9, vR));
    // fine radial striations like a real fin membrane
    float st = 0.5 + 0.5 * cos(vA * 6.2831 * 11.0);
    float vein = smoothstep(0.8, 1.0, st) * smoothstep(0.05, 0.35, vR);
    float fine = smoothstep(0.8, 1.0, 0.5 + 0.5 * cos(vA * 6.2831 * 33.0)) * vR * 0.6;
    float edge = smoothstep(0.86, 1.0, vR);
    float side = 1.0 - smoothstep(0.0, 0.07, min(vA, 1.0 - vA));
    vec3 col = base * lit + vec3(1.0) * spec;
    col = mix(col, vec3(1.0), vein * 0.35 + fine * 0.15);   // pale veins
    col = mix(col, uEdge, edge * 0.55 + side * 0.25);       // soft coloured rim keeps the shape on light desktops
    float a = 0.24 + 0.24 * vR + fres * 0.18 + vein * 0.1 + fine * 0.04 + edge * 0.42 + side * 0.15;
    a *= smoothstep(0.0, 0.12, vR);
    if (uHand > 0.5) {
      float finger = 1.0 - smoothstep(0.18, 0.42, abs(fract(vA * 4.0) - 0.5) * (0.4 + 1.6 * vR));
      col = mix(uRoot, vec3(1.0), 0.25) * lit + spec * 0.5;
      a = (0.75 - 0.25 * vR) * mix(0.25, 1.0, finger);
    }
    a = clamp(a, 0.0, 0.92);
    gl_FragColor = vec4(col * a, a);
  }
`;
const LINE_VERT = /* glsl */ `
  ${FAN}
  void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(fanAt(aParam.x, aParam.y), 1.0); }
`;
const LINE_FRAG = /* glsl */ `
  uniform vec3 uBulb, uEdge; uniform float uGlow;
  void main(){ float a = 0.45 * min(uGlow, 1.0) + 0.1; vec3 c = mix(uEdge, uBulb, 0.45); gl_FragColor = vec4(c * a, a); }
`;
const BULB_VERT = /* glsl */ `
  ${FAN}
  uniform float uPx, uScale;
  attribute float aSize;
  varying float vSeed;
  void main(){
    vec4 mv = modelViewMatrix * vec4(fanAt(aParam.x, aParam.y), 1.0);
    gl_Position = projectionMatrix * mv;
    vSeed = aParam.z + aExt * 7.0;
    float twinkle = 0.88 + 0.12 * sin(uTime * 2.3 + vSeed * 40.0);
    gl_PointSize = aSize * uScale * uPx * twinkle / -mv.z;
  }
`;
const BULB_FRAG = /* glsl */ `
  uniform vec3 uBulb, uEdge; uniform float uGlow;
  varying float vSeed;
  void main(){
    vec2 q = gl_PointCoord - 0.5;
    float d = length(q) * 2.0;
    if (d > 1.0) discard;
    // pearl: bright core, a thin iridescent ring, soft halo, tiny highlight
    float core = 1.0 - smoothstep(0.34, 0.5, d);
    float ring = smoothstep(0.42, 0.5, d) * (1.0 - smoothstep(0.5, 0.62, d));
    float halo = exp(-d * d * 3.0) * 0.6 * uGlow;
    vec3 irid = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + vSeed));
    vec3 col = mix(mix(uBulb, uEdge, 0.3), vec3(1.0), core * (1.0 - smoothstep(0.0, 0.3, d)) + 0.2);
    col = mix(col, mix(uBulb, irid, 0.2), ring * 0.4);
    col += vec3(1.0) * (1.0 - smoothstep(0.0, 0.12, length(q - vec2(-0.08, 0.08)) * 2.0)) * 0.6;
    float a = clamp(core + ring * 0.85 + halo, 0.0, 1.0);
    vec3 halocol = mix(uEdge, uBulb, 0.85);
    col = mix(halocol, col, clamp(core + ring, 0.0, 1.0));
    gl_FragColor = vec4(col * a, a * (0.6 + 0.4 * max(core, ring)));
  }
`;

/* ---------------- geometry ---------------- */
function bodyGeometry() {
  const NT = 72, NA = 48;
  const pos = [], tA = [], index = [];
  for (let i = 0; i <= NT; i++) {
    const t = i / NT;
    for (let j = 0; j <= NA; j++) {
      pos.push(...surf(t, (j / NA) * Math.PI * 2));
      tA.push(t);
    }
  }
  const row = NA + 1;
  for (let i = 0; i < NT; i++)
    for (let j = 0; j < NA; j++) {
      const a = i * row + j, b = a + row;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(tA, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const EYE_T = 0.13, EYE_R = 0.066;
function eyeCentre() {
  const { ry, rz, yc } = prof(EYE_T);
  return [xOf(EYE_T), yc + ry * 0.32, rz * 0.9];
}
function eyeGeometry() {
  const c = eyeCentre();
  const parts = [];
  for (const z of [1, -1]) {
    const e = new THREE.SphereGeometry(EYE_R, 24, 16);
    e.translate(c[0], c[1], z * c[2]);
    parts.push(e);
  }
  const g = mergeGeometries(parts);
  g.setAttribute('aT', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(EYE_T), 1));
  return g;
}

class FanBuilder {
  constructor() {
    this.fan = { pos: [], P: [], Tn: [], D: [], param: [], dims: [], ext: [], index: [] };
    this.line = { pos: [], P: [], Tn: [], D: [], param: [], dims: [], ext: [] };
    this.bulb = { pos: [], P: [], Tn: [], D: [], param: [], dims: [], ext: [], size: [] };
  }
  push(target, P, T, D, a, r, seed, tA, dims, ext) {
    target.pos.push(...P);
    target.P.push(...P); target.Tn.push(...T); target.D.push(...D);
    target.param.push(a, r, seed, tA); target.dims.push(...dims); target.ext.push(ext);
  }
  addFan({ P, T, D, len, w0, spread, tA, bulbs = 0, stalk = [0.08, 0.22], NA = 24, NR = 14 }) {
    const seed = Math.random();
    const dims = [len, w0, spread];
    const f = this.fan;
    const start = f.P.length / 3;
    for (let i = 0; i <= NR; i++)
      for (let j = 0; j <= NA; j++) this.push(f, P, T, D, j / NA, i / NR, seed, tA, dims, 0);
    const row = NA + 1;
    for (let i = 0; i < NR; i++)
      for (let j = 0; j < NA; j++) {
        const a = start + i * row + j, b = a + row;
        f.index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    for (let k = 0; k < bulbs; k++) this.stalk(P, T, D, 0.12 + Math.random() * 0.76, 1, seed, tA, dims, stalk);
  }
  /** A fine curved stalk (3 segments) ending in a pearl bulb. */
  stalk(P, T, D, a, r, seed, tA, dims, range) {
    const ext = range[0] + Math.random() * (range[1] - range[0]);
    const steps = [0.001, ext / 6, (2 * ext) / 6, (3 * ext) / 6, (4 * ext) / 6, (5 * ext) / 6, ext];
    for (let s = 0; s < 6; s++) {
      this.push(this.line, P, T, D, a, r, seed, tA, dims, steps[s]);
      this.push(this.line, P, T, D, a, r, seed, tA, dims, steps[s + 1]);
    }
    this.push(this.bulb, P, T, D, a, r, seed, tA, dims, ext);
    this.bulb.size.push(0.075 + Math.random() * 0.05);
  }
  static geometry(src, indexed) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(src.pos, 3));
    g.setAttribute('aP', new THREE.Float32BufferAttribute(src.P, 3));
    g.setAttribute('aTan', new THREE.Float32BufferAttribute(src.Tn, 3));
    g.setAttribute('aDir', new THREE.Float32BufferAttribute(src.D, 3));
    g.setAttribute('aParam', new THREE.Float32BufferAttribute(src.param, 4));
    g.setAttribute('aDims', new THREE.Float32BufferAttribute(src.dims, 3));
    g.setAttribute('aExt', new THREE.Float32BufferAttribute(src.ext, 1));
    if (src.size) g.setAttribute('aSize', new THREE.Float32BufferAttribute(src.size, 1));
    if (indexed) g.setIndex(src.index);
    return g;
  }
}

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

function buildFins() {
  const fins = new FanBuilder();
  const hands = new FanBuilder();
  // dorsal crest along the whole back and down the tail stalk, biggest over the shoulders
  for (let k = 0; k < 10; k++) {
    const t = 0.1 + 0.088 * k;
    const big = Math.sin(Math.PI * Math.min(1, (k + 0.8) / 8));
    fins.addFan({ P: surf(t, 0, 0.88), T: [1, 0, 0], D: norm([-1.1 - 0.08 * k, 1, 0]),
      len: 0.18 + 0.3 * big, w0: 0.16, spread: 0.34, tA: t, bulbs: k % 3 === 1 ? 2 : 1 });
  }
  // belly skirt, trailing along the stalk
  for (let k = 0; k < 8; k++) {
    const t = 0.3 + 0.085 * k;
    fins.addFan({ P: surf(t, Math.PI, 0.88), T: [1, 0, 0], D: norm([-1.0 - 0.1 * k, -1, 0]),
      len: 0.2 + 0.16 * Math.sin(Math.PI * (k + 1) / 9), w0: 0.15, spread: 0.3, tA: t, bulbs: k % 3 === 2 ? 1 : 0 });
  }
  // frills wrapping the tail stalk all the way to the fan
  for (const z of [1, -1])
    for (let k = 0; k < 4; k++) {
      // loosely overlapping, irregular in place, size and angle
      const t = 0.66 + 0.075 * k + (Math.random() - 0.5) * 0.05;
      const ang = z * (1.57 + (Math.random() - 0.5) * 0.9);
      fins.addFan({ P: surf(t, ang, 0.85), T: norm([0.2, 1, 0]), D: norm([-1, (Math.random() - 0.5) * 0.7, z * (0.25 + Math.random() * 0.25)]),
        len: 0.16 + Math.random() * 0.12, w0: 0.12 + Math.random() * 0.08, spread: 0.2 + Math.random() * 0.1, tA: t, bulbs: k === 3 ? 1 : 0 });
    }
  // a few soft side frills behind the head (both sides)
  for (const z of [1, -1])
    for (let k = 0; k < 3; k++) {
      const t = 0.42 + 0.12 * k;
      fins.addFan({ P: surf(t, z * 0.8, 0.9), T: norm([0.35, 1, 0]), D: norm([-1, 0.55, z * 0.4]),
        len: 0.2 + 0.05 * k, w0: 0.16, spread: 0.26, tA: t, bulbs: 0 });
    }
  // veil tail fan
  const root = surf(0.99, 0, 0);
  for (const dy of [0.9, 0.45, 0, -0.45, -0.9]) {
    const D = norm([-1, dy, 0]);
    fins.addFan({ P: root, T: norm([D[1], -D[0], 0]), D, len: 0.62 + 0.12 * (1 - Math.abs(dy)), w0: 0.1, spread: 0.5,
      tA: 0.99, bulbs: 3, stalk: [0.1, 0.3], NA: 28, NR: 16 });
  }
  // finger-like pectoral fins
  for (const z of [1, -1])
    hands.addFan({ P: surf(0.27, z * 1.9, 0.95), T: [1, 0, 0], D: norm([-0.5, -0.75, z * 0.6]),
      len: 0.3, w0: 0.1, spread: 0.3, tA: 0.27, NA: 24, NR: 12 });
  // pearls on soft threads all over the back and flanks
  for (let k = 0; k < 24; k++) {
    const t = 0.12 + Math.random() * 0.62;
    const ang = (Math.random() * 2 - 1) * 1.6;
    const P = surf(t, ang, 1);
    fins.stalk(P, [1, 0, 0], norm([-0.35, Math.cos(ang), Math.sin(ang)]), 0.5, 0, Math.random(), t, [0, 0, 0], [0.05, 0.16]);
  }
  return {
    fins: FanBuilder.geometry(fins.fan, true),
    hands: FanBuilder.geometry(hands.fan, true),
    lines: FanBuilder.geometry(fins.line, false),
    bulbs: FanBuilder.geometry(fins.bulb, false),
  };
}

let BODY_GEO, EYE_GEO;

export class FrillFish {
  constructor(env, index) {
    this.kind = 'fish';
    this.env = env;
    this.size = 1.35 + Math.random() * 0.4;
    this.presetIndex = index;
    this.swimPhase = Math.random() * 6.28;
    BODY_GEO ??= bodyGeometry();
    EYE_GEO ??= eyeGeometry();
    const fin = buildFins(); // per fish: own ruffle seeds and pearls
    this.geos = fin;
    const ec = eyeCentre();
    this.u = {
      uTime: { value: 0 }, uSwim: { value: 0 }, uAmp: { value: 0.2 }, uHand: { value: 0 },
      uBase: { value: new THREE.Color() }, uBelly: { value: new THREE.Color() }, uCore: { value: new THREE.Color() },
      uRim: { value: new THREE.Color() }, uRoot: { value: new THREE.Color() }, uFrill: { value: new THREE.Color() },
      uEdge: { value: new THREE.Color() }, uBulb: { value: new THREE.Color() },
      uGlow: { value: 1 }, uPx: { value: 600 }, uScale: { value: 1 }, uEyeC: { value: new THREE.Vector3(...ec) },
    };
    const mat = (vert, frag, extra = {}, opts = {}) =>
      new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: { ...this.u, ...extra }, ...opts });
    const clear = { transparent: true, premultipliedAlpha: true, depthWrite: false };
    this.group = new THREE.Group();
    this.meshes = [
      new THREE.Mesh(BODY_GEO, mat(BODY_VERT, BODY_FRAG, {}, { transparent: true, premultipliedAlpha: true })),
      new THREE.Mesh(EYE_GEO, mat(BODY_VERT, EYE_FRAG)),
      new THREE.Mesh(fin.hands, mat(FRILL_VERT, FRILL_FRAG, { uHand: { value: 1 } }, { side: THREE.DoubleSide, transparent: true, premultipliedAlpha: true })),
      new THREE.Mesh(fin.fins, mat(FRILL_VERT, FRILL_FRAG, {}, { side: THREE.DoubleSide, ...clear })),
      new THREE.LineSegments(fin.lines, mat(LINE_VERT, LINE_FRAG, {}, clear)),
      new THREE.Points(fin.bulbs, mat(BULB_VERT, BULB_FRAG, {}, clear)),
    ];
    this.meshes.forEach((m, i) => { m.frustumCulled = false; m.renderOrder = i; this.group.add(m); });
    this.group.scale.setScalar(this.size);
    this.u.uScale.value = this.size;
    env.scene.add(this.group);
    this.radius = 1.25 * this.size; // body plus membranes
    this.swim = new Glider(
      { size: this.size, radius: this.radius, speed: 0.8 + Math.random() * 0.35, turn: 0.9, bank: 0.35, maxPitch: 0.3,
        maxDepthYaw: 0.35, uturnRate: 10, upHint: new THREE.Vector3(0, 1, 0), spawnX: env.spawnX?.() },
      env,
    );
    this.applyLook();
  }
  get pos() { return this.swim.pos; }
  applyLook() {
    const s = this.env.state.fish;
    const MIX = ['pink', 'lavender', 'pink', 'peach'];
    const id = s.color === 'mix' ? MIX[this.presetIndex % MIX.length] : s.color;
    const p = FISH_PRESETS.find((x) => x.id === id);
    for (const k of ['base', 'belly', 'core', 'rim', 'root', 'frill', 'edge', 'bulb'])
      this.u['u' + k[0].toUpperCase() + k.slice(1)].value.set(p[k]);
    this.u.uGlow.value = s.glow;
  }
  setPixelScale(px) { this.u.uPx.value = px; }
  update(dt, t) {
    const speed = this.swim.vel.length();
    this.swimPhase += dt * (3.0 + speed * 2.0) * (1 + this.swim.excite);
    this.u.uSwim.value = this.swimPhase;
    this.u.uTime.value = t;
    this.u.uAmp.value = 0.2 + 0.07 * Math.min(1, speed / 1.5) + this.swim.excite * 0.06;
    this.swim.update(dt, t, this.env, 1 + 0.1 * Math.sin(this.swimPhase * 2.0));
    this.group.position.copy(this.swim.pos);
    this.group.quaternion.copy(this.swim.quaternion);
  }
  setRenderSlot(slot) { this.meshes.forEach((m, i) => (m.renderOrder = slot * 10 + i)); }
  hitCircle() { return { center: this.swim.pos, r: this.radius * 0.75 }; }
  startle() { this.swim.excite = 1.6; this.swim.goalTimer = 0; }
  dispose() {
    this.group.removeFromParent();
    Object.values(this.geos).forEach((g) => g.dispose());
    this.meshes.forEach((m) => m.material.dispose());
  }
}
