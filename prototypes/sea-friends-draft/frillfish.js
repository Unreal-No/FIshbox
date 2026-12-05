// Glow-frill fish (style C): soft pink body with a peach core and lilac rim, many layered
// translucent membranes with fine radial veins, thin filaments ending in glowing bulbs.
// Local frame: forward +X, dorsal +Y, flank toward ±Z. Nose at x = +0.8, tail root at x = -0.8.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Glider } from './swim.js';

export const FISH_PRESETS = [
  { id: 'pink', name: 'ชมพู', base: '#f6a8c6', core: '#ffd8cc', rim: '#c9b4ff', frill: '#c3cdfb', edge: '#e9a5d2', bulb: '#fff1e6' },
  { id: 'peach', name: 'พีช', base: '#ffaea6', core: '#ffe2cf', rim: '#ffc2dc', frill: '#ffd0bd', edge: '#f2a183', bulb: '#fff6dc' },
  { id: 'lavender', name: 'ลาเวนเดอร์', base: '#c3a3f0', core: '#f1d6ff', rim: '#97c3ff', frill: '#cdd6ff', edge: '#b495ee', bulb: '#f2f0ff' },
];

const WAVE = /* glsl */ `
  uniform float uTime, uSwim, uAmp;
  // lateral S-wave: grows toward the tail, travels backward
  float bodyWave(float t){
    float tc = clamp(t, 0.0, 1.4);
    return uAmp * pow(tc, 1.4) * sin(uSwim - t * 5.0) + 0.05 * sin(uSwim + 1.4) * (1.0 - clamp(t, 0.0, 1.0));
  }
`;

const BODY_VERT = /* glsl */ `
  ${WAVE}
  attribute float aT;
  varying vec3 vN, vV;
  void main(){
    vec3 p = position;
    p.z += bodyWave(aT);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const BODY_FRAG = /* glsl */ `
  uniform vec3 uBase, uCore, uRim;
  uniform float uEye;
  varying vec3 vN, vV;
  void main(){
    vec3 n = normalize(vN); vec3 v = normalize(vV);
    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = 1.0 - ndv;
    vec3 L = normalize(vec3(-0.35, 0.85, 0.55));
    vec3 h = normalize(L + v);
    float nh = max(dot(n, h), 0.0);
    float spec = pow(nh, 50.0) * 0.4 + pow(nh, 10.0) * 0.08;
    vec3 col;
    float a;
    if (uEye > 0.5) {
      col = vec3(0.16, 0.08, 0.3) * (0.6 + 0.4 * dot(n, L)) + vec3(1.0) * pow(nh, 120.0) * 2.0;
      a = 1.0;
    } else {
      // subsurface-ish: peach glow where the body faces you, pink toward the sides, lilac at the rim
      col = mix(uBase, uCore, pow(1.0 - fres, 3.0) * 0.32);
      col = mix(col, uRim, pow(fres, 2.6) * 0.85);
      col = col * (0.82 + 0.18 * dot(n, L)) + vec3(1.0) * spec;
      a = 0.94 - pow(fres, 3.0) * 0.3;
    }
    gl_FragColor = vec4(col * a, a);
  }
`;

// Membranes, filaments and bulbs share one placement function so they move together.
const FAN = /* glsl */ `
  ${WAVE}
  attribute vec3 aP, aTan, aDir;
  attribute vec4 aParam;   // a (across), r (out), seed, attach t
  attribute vec3 aDims;    // length, base width, extra width at the edge
  attribute float aExt;    // filament extension beyond the edge
  vec3 fanPos(out float r, out float a){
    a = aParam.x; r = aParam.y;
    float seed = aParam.z, tA = aParam.w;
    vec3 T = normalize(aTan), D = normalize(aDir), N = normalize(cross(T, D));
    float len = aDims.x;
    float across = 2.0 * a - 1.0;
    float reach = r * (1.0 - 0.38 * across * across);          // rounded petal tip
    float width = aDims.y + aDims.z * sin(min(r, 1.0) * 2.4);  // widest two-thirds out
    vec3 p = aP + T * ((a - 0.5) * width) + D * (reach * len);
    // soft ruffled edge + slow flutter
    p += N * (0.05 * len / 0.4 * pow(r, 1.6) * sin(a * 7.0 + uTime * 2.2 + seed * 6.28)
            + 0.07 * len * r * sin(uTime * 3.0 + seed * 9.0 + r * 2.5));
    if (aExt > 0.0) {
      vec3 E = normalize(D + T * (a - 0.5) * 1.2 + N * 0.4 * sin(seed * 31.0));
      p += E * aExt + N * 0.03 * sin(uTime * 2.2 + seed * 17.0) * aExt * 4.0 + vec3(0.0, -0.25, 0.0) * aExt * aExt;
    }
    p.z += bodyWave(tA + r * len * 0.35 + aExt * 0.5);
    return p;
  }
`;
const FRILL_VERT = /* glsl */ `
  ${FAN}
  varying float vA, vR;
  void main(){
    float r, a;
    vec3 p = fanPos(r, a);
    vA = a; vR = r;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const FRILL_FRAG = /* glsl */ `
  uniform vec3 uFrill, uEdge;
  uniform float uKind;
  varying float vA, vR;
  void main(){
    float f = abs(fract(vA * 7.0) - 0.5);
    float vein = (1.0 - smoothstep(0.0, 0.035, f)) * smoothstep(0.08, 0.35, vR);
    float fine = (1.0 - smoothstep(0.0, 0.03, abs(fract(vA * 21.0) - 0.5))) * 0.35 * vR;
    float edge = smoothstep(0.86, 1.0, vR);
    vec3 col = mix(uFrill, uEdge, edge * 0.85 + vR * 0.2);
    col = mix(col, uEdge * 0.85, vein * 0.55 + fine * 0.25);
    float a = 0.13 + 0.2 * vR + vein * 0.3 + fine * 0.1 + edge * 0.42;
    if (uKind > 0.5) { col = mix(uEdge, vec3(1.0), 0.15); a = 0.55 + 0.25 * vR; }
    a = clamp(a, 0.0, 1.0);
    gl_FragColor = vec4(col * a, a);
  }
`;
const LINE_VERT = /* glsl */ `
  ${FAN}
  void main(){ float r, a; gl_Position = projectionMatrix * modelViewMatrix * vec4(fanPos(r, a), 1.0); }
`;
const LINE_FRAG = /* glsl */ `
  uniform vec3 uBulb; uniform float uGlow;
  uniform vec3 uEdge;
  void main(){ float a = 0.4 * uGlow; vec3 c = mix(uEdge, uBulb, 0.5); gl_FragColor = vec4(c * a, a); }
`;
const BULB_VERT = /* glsl */ `
  ${FAN}
  uniform float uPx, uScale;
  attribute float aSize;
  void main(){
    float r, a;
    vec4 mv = modelViewMatrix * vec4(fanPos(r, a), 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScale * uPx / -mv.z;
  }
`;
const BULB_FRAG = /* glsl */ `
  uniform vec3 uBulb, uEdge; uniform float uGlow;
  void main(){
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float core = 1.0 - smoothstep(0.18, 0.36, d);
    float halo = exp(-d * d * 3.5) * 0.55;
    float a = clamp(core + halo * uGlow, 0.0, 1.0);
    float ring = smoothstep(0.3, 0.42, d) * (1.0 - smoothstep(0.42, 0.6, d));
    vec3 col = mix(mix(uBulb * vec3(1.0, 0.86, 0.9), uEdge, ring * 0.8), vec3(1.0), core);
    a = max(a, ring * 0.7);
    gl_FragColor = vec4(col * a, a * (0.55 + 0.45 * core));
  }
`;

// round head, plump middle, a soft (not pointed) tail root
const rOf = (t) => 0.32 * Math.pow(t, 0.45) * Math.pow(1 - t, 0.75) * 2.0 + 0.07 * Math.pow(t, 2.5);
const xOf = (t) => 0.8 - 1.6 * t;

function bodyGeometry() {
  const NT = 56, NA = 32;
  const pos = [], tA = [], index = [];
  for (let i = 0; i <= NT; i++) {
    const t = i / NT;
    const r = rOf(t);
    for (let j = 0; j <= NA; j++) {
      const a = (j / NA) * Math.PI * 2;
      pos.push(xOf(t), r * Math.cos(a) * 1.05, r * Math.sin(a) * 0.78);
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

function eyeGeometry() {
  const parts = [];
  for (const z of [1, -1]) {
    const e = new THREE.SphereGeometry(0.055, 16, 12);
    e.translate(0.6, 0.07, z * 0.205);
    parts.push(e);
  }
  const g = mergeGeometries(parts);
  const n = g.attributes.position.count;
  g.setAttribute('aT', new THREE.Float32BufferAttribute(new Float32Array(n).fill(0.12), 1));
  return g;
}

/** Collects fans (membranes), filaments and bulbs, then builds the three geometries. */
class FanBuilder {
  constructor() {
    this.fan = { pos: [], P: [], Tn: [], D: [], param: [], dims: [], ext: [], index: [], kind: [] };
    this.line = { pos: [], P: [], Tn: [], D: [], param: [], dims: [], ext: [] };
    this.bulb = { pos: [], P: [], Tn: [], D: [], param: [], dims: [], ext: [], size: [] };
  }
  push(target, P, T, D, a, r, seed, tA, dims, ext) {
    target.pos.push(...P);
    target.P.push(...P); target.Tn.push(...T); target.D.push(...D);
    target.param.push(a, r, seed, tA); target.dims.push(...dims); target.ext.push(ext);
  }
  addFan({ P, T, D, len, w0, spread, tA, bulbs = 0, bulbLen = [0.1, 0.25] }) {
    const seed = Math.random();
    const dims = [len, w0, spread];
    const NA = 12, NR = 9;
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
    for (let k = 0; k < bulbs; k++) {
      const a = 0.1 + Math.random() * 0.8;
      const ext = bulbLen[0] + Math.random() * (bulbLen[1] - bulbLen[0]);
      this.push(this.line, P, T, D, a, 1, seed, tA, dims, 0.001);
      this.push(this.line, P, T, D, a, 1, seed, tA, dims, ext);
      this.push(this.bulb, P, T, D, a, 1, seed, tA, dims, ext);
      this.bulb.size.push(0.11 + Math.random() * 0.06);
    }
  }
  /** A bulb on a short filament straight out of the body surface. */
  addBodyBulb(P, D, tA) {
    const T = [1, 0, 0];
    const seed = Math.random();
    const ext = 0.07 + Math.random() * 0.12;
    const dims = [0, 0, 0];
    this.push(this.line, P, T, D, 0.5, 0, seed, tA, dims, 0.001);
    this.push(this.line, P, T, D, 0.5, 0, seed, tA, dims, ext);
    this.push(this.bulb, P, T, D, 0.5, 0, seed, tA, dims, ext);
    this.bulb.size.push(0.08 + Math.random() * 0.05);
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
  const paddles = new FanBuilder();
  // dorsal crest: overlapping layered membranes, biggest mid-back
  for (let k = 0; k < 5; k++) {
    const t = 0.22 + 0.13 * k;
    fins.addFan({ P: [xOf(t), rOf(t) * 0.9, 0], T: [1, 0, 0], D: norm([-0.7, 1, 0]),
      len: 0.34 + 0.14 * Math.sin((Math.PI * (k + 0.5)) / 5), w0: 0.16, spread: 0.36, tA: t, bulbs: 1 });
  }
  // belly frills
  for (let k = 0; k < 3; k++) {
    const t = 0.42 + 0.15 * k;
    fins.addFan({ P: [xOf(t), -rOf(t) * 0.9, 0], T: [1, 0, 0], D: norm([-0.75, -1, 0]),
      len: 0.28 + 0.05 * k, w0: 0.16, spread: 0.3, tA: t, bulbs: k === 2 ? 1 : 0 });
  }
  // flank petals, both sides, layered toward the tail
  for (const z of [1, -1])
    for (let k = 0; k < 3; k++) {
      const t = 0.36 + 0.16 * k;
      fins.addFan({ P: [xOf(t), 0.1 * rOf(t), z * 0.7 * rOf(t)], T: norm([0.2, 1, 0]), D: norm([-1, 0.25, z * 0.3]),
        len: 0.3 + 0.05 * k, w0: 0.22, spread: 0.24, tA: t, bulbs: k === 2 ? 1 : 0 });
    }
  // tail: three big fans
  for (const dy of [0.5, 0, -0.5])
    fins.addFan({ P: [xOf(0.97), 0, 0], T: [0, 1, 0], D: norm([-1, dy, 0]), len: 0.58, w0: 0.1, spread: 0.5,
      tA: 0.97, bulbs: 3, bulbLen: [0.1, 0.26] });
  // pectoral paddles (opaque, hand-like)
  for (const z of [1, -1])
    paddles.addFan({ P: [xOf(0.3), -0.45 * rOf(0.3), z * 0.7 * rOf(0.3)], T: [1, 0, 0], D: norm([-0.8, -0.7, z * 0.5]),
      len: 0.2, w0: 0.09, spread: 0.14, tA: 0.3 });
  // sparse bulbs on the back
  for (let k = 0; k < 10; k++) {
    const t = 0.15 + Math.random() * 0.7;
    const th = (Math.random() * 2 - 1) * 1.2;
    const r = rOf(t);
    const P = [xOf(t), Math.cos(th) * r * 1.05, Math.sin(th) * r * 0.78];
    fins.addBodyBulb(P, norm([-0.2, Math.cos(th), Math.sin(th)]), t);
  }
  return {
    fins: FanBuilder.geometry(fins.fan, true),
    paddles: FanBuilder.geometry(paddles.fan, true),
    lines: FanBuilder.geometry(fins.line, false),
    bulbs: FanBuilder.geometry(fins.bulb, false),
  };
}

let BODY_GEO, EYE_GEO;

export class FrillFish {
  constructor(env, index) {
    this.kind = 'fish';
    this.env = env;
    this.size = 1.4 + Math.random() * 0.45;
    this.presetIndex = index;
    this.swimPhase = Math.random() * 6.28;
    BODY_GEO ??= bodyGeometry();
    EYE_GEO ??= eyeGeometry();
    const fin = buildFins(); // per fish: random bulbs and fin seeds
    this.geos = fin;
    this.u = {
      uTime: { value: 0 }, uSwim: { value: 0 }, uAmp: { value: 0.09 },
      uBase: { value: new THREE.Color() }, uCore: { value: new THREE.Color() }, uRim: { value: new THREE.Color() },
      uFrill: { value: new THREE.Color() }, uEdge: { value: new THREE.Color() }, uBulb: { value: new THREE.Color() },
      uGlow: { value: 1 }, uPx: { value: 600 }, uScale: { value: 1 },
    };
    const mat = (vert, frag, extra = {}, opts = {}) =>
      new THREE.ShaderMaterial({
        vertexShader: vert, fragmentShader: frag, transparent: true, premultipliedAlpha: true,
        uniforms: { ...this.u, ...extra }, ...opts,
      });
    this.group = new THREE.Group();
    this.meshes = [
      new THREE.Mesh(BODY_GEO, mat(BODY_VERT, BODY_FRAG, { uEye: { value: 0 } })),
      new THREE.Mesh(EYE_GEO, mat(BODY_VERT, BODY_FRAG, { uEye: { value: 1 } })),
      new THREE.Mesh(fin.paddles, mat(FRILL_VERT, FRILL_FRAG, { uKind: { value: 1 } }, { side: THREE.DoubleSide })),
      new THREE.Mesh(fin.fins, mat(FRILL_VERT, FRILL_FRAG, { uKind: { value: 0 } }, { side: THREE.DoubleSide, depthWrite: false })),
      new THREE.LineSegments(fin.lines, mat(LINE_VERT, LINE_FRAG, {}, { depthWrite: false })),
      new THREE.Points(fin.bulbs, mat(BULB_VERT, BULB_FRAG, {}, { depthWrite: false })),
    ];
    this.meshes.forEach((m, i) => { m.frustumCulled = false; m.renderOrder = i; this.group.add(m); });
    this.group.scale.setScalar(this.size);
    this.u.uScale.value = this.size;
    env.scene.add(this.group);
    this.radius = 1.2 * this.size; // body plus petal fins
    this.swim = new Glider(
      { size: this.size, radius: this.radius, speed: 0.9 + Math.random() * 0.4, turn: 0.9, bank: 0.35, maxPitch: 0.3, maxDepthYaw: 0.35, uturnRate: 10,
        upHint: new THREE.Vector3(0, 1, 0), spawnX: env.spawnX?.() },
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
    this.u.uBase.value.set(p.base); this.u.uCore.value.set(p.core); this.u.uRim.value.set(p.rim);
    this.u.uFrill.value.set(p.frill); this.u.uEdge.value.set(p.edge); this.u.uBulb.value.set(p.bulb);
    this.u.uGlow.value = s.glow;
  }
  setPixelScale(px) { this.u.uPx.value = px; }
  update(dt, t) {
    const speed = this.swim.vel.length();
    this.swimPhase += dt * (3.2 + speed * 2.2) * (1 + this.swim.excite);
    this.u.uSwim.value = this.swimPhase;
    this.u.uTime.value = t;
    this.u.uAmp.value = 0.22 + 0.08 * Math.min(1, speed / 1.5) + this.swim.excite * 0.06;
    this.swim.update(dt, t, this.env, 1 + 0.12 * Math.sin(this.swimPhase * 2.0));
    this.group.position.copy(this.swim.pos);
    this.group.quaternion.copy(this.swim.quaternion);
  }
  setRenderSlot(slot) { this.meshes.forEach((m, i) => (m.renderOrder = slot * 10 + i)); }
  hitCircle() { return { center: this.swim.pos, r: this.radius * 0.8 }; }
  startle() { this.swim.excite = 1.6; this.swim.goalTimer = 0; }
  dispose() {
    this.group.removeFromParent();
    Object.values(this.geos).forEach((g) => g.dispose());
    this.meshes.forEach((m) => m.material.dispose());
  }
}
