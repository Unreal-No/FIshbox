// Vinyl-toy manta (style B): cobalt top with white oval spots, white belly that wraps round the
// wing edge, curled cephalic fins, glossy black eyes, thin whip tail. Opaque soft plastic.
// Local frame: forward +X, dorsal +Y, span along Z. Half-span 1.6, body length ~1.25.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Glider } from './swim.js';

export const MANTA_PRESETS = [
  { id: 'cobalt', name: 'น้ำเงิน', top: '#2463d8', light: '#a3b8f6', belly: '#f2f5ff' },
  { id: 'violet', name: 'ม่วง', top: '#6347d6', light: '#bba9f7', belly: '#f6f3ff' },
  { id: 'teal', name: 'เขียวทะเล', top: '#17958c', light: '#8fe0d4', belly: '#f0fcfa' },
];

const HALF_SPAN = 1.6;

const VERT = /* glsl */ `
  uniform float uFlap, uFlapAmp, uTail;
  attribute float aSheet;
  attribute float aEdge;
  attribute vec2 aWing;   // chord position v (0 lead .. 1 trail), chord length
  varying vec3 vN, vV, vLocal, vNl;
  varying float vSheet, vEdge;
  varying vec2 vWing;
  void main(){
    vec3 p = position;
    vec3 n = normal;
    float s = clamp(abs(p.z) / ${HALF_SPAN.toFixed(1)}, 0.0, 1.0);
    // wing beat: a wave travelling from the body to the tip (tip lags), amplitude grows outward
    float ph = uFlap - s * 1.8;
    float f = uFlapAmp * pow(s, 1.5) * sin(ph);
    float dfds = uFlapAmp * (1.5 * sqrt(max(s, 1e-3)) * sin(ph) - pow(s, 1.5) * 1.8 * cos(ph));
    // trailing edge lags a little behind the leading edge (soft, not a rigid board)
    f += uFlapAmp * 0.12 * pow(s, 1.2) * sin(ph - 0.9) * clamp(-p.x, 0.0, 1.0);
    p.y += f;
    float dfdz = dfds * sign(p.z) / ${HALF_SPAN.toFixed(1)};
    n = normalize(n + vec3(0.0, 0.0, -dfdz * n.y));
    // whip tail
    if (p.x < -0.62) {
      float L = -0.62 - p.x;
      p.y += sin(uTail - L * 3.2) * 0.07 * L + sin(uFlap - 2.2) * 0.05 * L;
      p.z += sin(uTail * 0.7 - L * 2.1) * 0.05 * L;
    }
    vSheet = aSheet; vEdge = aEdge; vLocal = position; vNl = n; vWing = aWing;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * n); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uTop, uLight, uBelly;
  uniform float uSpots, uPart, uSeed;
  varying vec3 vN, vV, vLocal, vNl;
  varying float vSheet, vEdge;
  varying vec2 vWing;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
    vec3 v = normalize(vV);
    vec3 L = normalize(vec3(-0.35, 0.85, 0.55));
    float dif = 0.66 + 0.34 * (dot(n, L) * 0.5 + 0.5) + 0.12 * max(dot(n, normalize(vec3(0.4, -0.2, 0.8))), 0.0);
    vec3 h = normalize(L + v);
    float nh = max(dot(n, h), 0.0);
    float spec = min(pow(nh, 70.0) * 0.4 + pow(nh, 7.0) * 0.12, 0.45);
    float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    vec3 base;
    if (uPart < 0.5) {
      float s = abs(vLocal.z) / ${HALF_SPAN.toFixed(1)};
      // lighter, slightly lavender centre near the head; deep cobalt toward the tips
      vec3 top = mix(uLight, uTop, smoothstep(0.0, 0.45, s + clamp(0.45 - vLocal.x, 0.0, 1.0) * 0.35));
      if (uSpots > 0.5) {
        vec2 q = vec2(abs(vLocal.z) / 0.2, vWing.x * vWing.y / 0.17);
        vec2 c = floor(q); vec2 fq = fract(q);
        float spot = 0.0;
        float need = mix(0.8, 0.4, smoothstep(0.12, 0.45, s));
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
          vec2 g = vec2(float(i), float(j));
          vec2 id = c + g + uSeed;
          vec2 o = vec2(hash(id), hash(id + 3.1)) * 0.5 + 0.25;
          float present = step(need, hash(id + 7.7));
          float r = (0.14 + 0.1 * hash(id + 9.2)) * (0.85 + 0.55 * s);
          vec2 d = (g + o - fq) * vec2(1.25, 1.0);
          spot = max(spot, present * (1.0 - smoothstep(r - 0.02, r + 0.03, length(d))));
        }
        float mask = smoothstep(0.1, 0.24, s) * smoothstep(0.035, 0.07, vEdge);
        top = mix(top, uBelly, spot * mask);
      }
      // the white underside wraps up around the edge as a rim band
      float mouth = exp(-pow(s / 0.13, 2.0)) * step(0.0, vLocal.x);
      top = mix(uBelly, top, smoothstep(0.02, 0.075 + 0.1 * mouth, vEdge));
      base = mix(uBelly * 0.97, top, vSheet);
    } else if (uPart < 1.5) {
      // cephalic fins: coloured outside, pale inside
      // same pattern on both lobes from any angle: blue back edge, white front edge and curled tip
      float white = max(smoothstep(0.35, 0.6, vEdge), smoothstep(0.55, 0.8, vSheet));
      base = mix(uTop, uBelly, white);
    } else if (uPart < 2.5) {
      base = vec3(0.02, 0.025, 0.05);
      spec = pow(nh, 90.0) * 1.6 + spec;
    } else if (uPart < 3.5) {
      base = uTop;
    } else {
      base = uBelly;
    }
    float lit = mix(clamp(dif, 0.78, 0.9), dif, vSheet * step(uPart, 0.5) + step(0.5, uPart));
    spec *= mix(0.45, 1.0, max(vSheet, step(0.5, uPart)));
    vec3 col = base * lit + vec3(1.0) * spec + uLight * fres * 0.06;
    col = min(col, vec3(0.97));
    gl_FragColor = vec4(col, 1.0);
  }
`;

function bodyGeometry() {
  const NU = 80, NV = 28;
  const parts = [];
  for (const sheet of [1, 0]) {
    const pos = [], sheetA = [], edgeA = [], wingA = [], index = [];
    for (let i = 0; i <= NU; i++) {
      const u = -1 + (2 * i) / NU;
      const s = Math.abs(u);
      const chord = (1 - Math.pow(s, 2.3)) * 1.3 + 0.04;
      const mid = -0.62 * Math.pow(s, 1.8); // swept-back crescent wings
      const lead = mid + 0.45 * chord - 0.09 * Math.exp(-Math.pow(s / 0.12, 2)); // mouth notch
      const trail = mid - 0.55 * chord;
      for (let j = 0; j <= NV; j++) {
        const v = j / NV;
        const x = lead + (trail - lead) * v;
        const sv = Math.sin(Math.PI * v);
        const th =
          0.2 * Math.pow(1 - s, 2.2) * Math.pow(sv, 0.6) +
          0.15 * Math.exp(-Math.pow(s / 0.24, 2)) * Math.pow(sv, 0.8) +
          0.012 * Math.pow(sv, 0.5);
        const camber = -0.1 * s * s + 0.03 * sv;
        const y = camber + (sheet ? th * 0.85 : -th * 0.45);
        pos.push(x, y, u * HALF_SPAN);
        sheetA.push(sheet);
        edgeA.push(Math.min(Math.min(v, 1 - v) * chord, (1 - s) * 0.9));
        wingA.push(v, chord);
      }
    }
    const row = NV + 1;
    for (let i = 0; i < NU; i++)
      for (let j = 0; j < NV; j++) {
        const a = i * row + j, b = a + row, c = b + 1, d = a + 1;
        if (sheet) index.push(a, d, b, b, d, c);
        else index.push(a, b, d, b, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSheet', new THREE.Float32BufferAttribute(sheetA, 1));
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edgeA, 1));
    g.setAttribute('aWing', new THREE.Float32BufferAttribute(wingA, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    parts.push(g);
  }
  return mergeGeometries(parts);
}

function cephalicGeometry() {
  // flat lobes: a strip that curls down and inward in front of the head, wide fore-aft
  const parts = [];
  const N = 30;
  for (const z of [1, -1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.55, 0.03, 0.29 * z),
      new THREE.Vector3(0.7, -0.01, 0.33 * z),
      new THREE.Vector3(0.79, -0.14, 0.28 * z),
      new THREE.Vector3(0.76, -0.27, 0.16 * z),
      new THREE.Vector3(0.67, -0.28, 0.08 * z),
    ]);
    const pos = [], index = [], sheetA = [], edgeA = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const c = curve.getPoint(u);
      const w = 0.17 * (1 - 0.35 * u) * Math.sqrt(Math.max(0, 1 - Math.pow(u, 6))) + 0.01;
      pos.push(c.x + w * 0.5, c.y, c.z, c.x - w * 0.5, c.y + 0.02, c.z);
      sheetA.push(u, u); edgeA.push(1, 0); // along the lobe, front/back edge
    }
    for (let i = 0; i < N; i++) {
      const a = i * 2;
      if (z > 0) index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSheet', new THREE.Float32BufferAttribute(sheetA, 1));
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edgeA, 1));
    g.setIndex(index);
    g.computeVertexNormals();
    parts.push(g);
  }
  return mergeGeometries(parts);
}

function eyeGeometry() {
  const parts = [];
  for (const z of [1, -1]) {
    const e = new THREE.SphereGeometry(0.048, 20, 14);
    e.translate(0.47, 0.04, 0.35 * z);
    parts.push(e);
  }
  return mergeGeometries(parts);
}

function whiteGeometry() {
  const parts = [];
  for (const z of [1, -1]) {
    const ring = new THREE.SphereGeometry(0.066, 20, 14);
    ring.scale(1, 1, 0.6);
    ring.translate(0.47, 0.04, 0.33 * z);
    parts.push(ring);
  }
  return mergeGeometries(parts);
}

function tailGeometry() {
  const len = 1.05;
  const tail = new THREE.CylinderGeometry(0.004, 0.032, len, 8, 40, false);
  tail.rotateZ(Math.PI / 2); // +y end → -x
  tail.translate(-0.62 - len / 2, 0.01, 0);
  const fin = new THREE.ConeGeometry(0.065, 0.26, 16);
  fin.rotateZ(-0.55);
  fin.translate(-0.48, 0.15, 0);
  // a tiny pectoral-like nub on each side of the tail root (the rear "ears" in the reference)
  const nubA = new THREE.SphereGeometry(0.06, 12, 8);
  nubA.scale(1.2, 0.6, 0.8);
  nubA.translate(-0.42, 0.1, 0.17);
  const nubB = nubA.clone();
  nubB.translate(0, 0, -0.34);
  return mergeGeometries([tail.toNonIndexed(), fin.toNonIndexed(), nubA.toNonIndexed(), nubB.toNonIndexed()]);
}

const GEO = {};
function geo() {
  if (!GEO.body) {
    GEO.body = bodyGeometry();
    GEO.cephalic = cephalicGeometry();
    GEO.eyes = eyeGeometry();
    GEO.white = whiteGeometry();
    GEO.tail = tailGeometry();
  }
  return GEO;
}

export class Manta {
  constructor(env, index) {
    this.kind = 'manta';
    this.env = env;
    this.size = 1.15 + Math.random() * 0.35;
    this.presetIndex = index;
    this.flap = Math.random() * Math.PI * 2;
    this.tail = 0;
    this.flapRate = 1.5 + Math.random() * 0.3; // rad/s → a slow, graceful beat
    this.u = {
      uFlap: { value: 0 }, uFlapAmp: { value: 0.36 }, uTail: { value: 0 },
      uTop: { value: new THREE.Color() }, uLight: { value: new THREE.Color() }, uBelly: { value: new THREE.Color() },
      uSpots: { value: 1 }, uSeed: { value: Math.floor(Math.random() * 50) },
    };
    const mk = (part) =>
      new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
        uniforms: { ...this.u, uPart: { value: part } },
      });
    const g = geo();
    this.group = new THREE.Group();
    this.meshes = [
      new THREE.Mesh(g.body, mk(0)),
      new THREE.Mesh(g.cephalic, mk(1)),
      new THREE.Mesh(g.eyes, mk(2)),
      new THREE.Mesh(g.tail, mk(3)),
      new THREE.Mesh(g.white, mk(4)),
    ];
    for (const m of this.meshes) { m.frustumCulled = false; this.group.add(m); }
    this.group.scale.setScalar(this.size);
    env.scene.add(this.group);
    this.radius = HALF_SPAN * this.size * 0.95;
    // dorsal side tilted ~40° toward the viewer so the spotted back reads on screen
    this.swim = new Glider(
      { size: this.size, radius: this.radius, speed: 1.1 + Math.random() * 0.3, turn: 0.55, bank: 0.5, maxRoll: 0.35, maxPitch: 0.4,
        upHint: new THREE.Vector3(0, 1, 0), viewTilt: 0.5, floorMargin: 1.0, uturnRate: 3.5, maxDepthYaw: 0.6, spawnX: env.spawnX?.() },
      env,
    );
    this.applyLook();
  }
  get pos() { return this.swim.pos; }
  applyLook() {
    const s = this.env.state.manta;
    const p = s.color === 'mix' ? MANTA_PRESETS[this.presetIndex % MANTA_PRESETS.length] : MANTA_PRESETS.find((x) => x.id === s.color);
    this.u.uTop.value.set(p.top);
    this.u.uLight.value.set(p.light);
    this.u.uBelly.value.set(p.belly);
    this.u.uSpots.value = s.spots ? 1 : 0;
  }
  update(dt, t) {
    const rate = this.flapRate * (1 + this.swim.excite * 1.2);
    this.flap += dt * rate;
    this.tail += dt * 2.2;
    // thrust on the downstroke: speed surges, then glides
    const surge = 1 + 0.25 * Math.sin(this.flap - 0.6);
    this.swim.update(dt, t, this.env, surge);
    this.u.uFlap.value = this.flap;
    this.u.uTail.value = this.tail;
    this.group.position.copy(this.swim.pos);
    this.group.position.y += Math.sin(this.flap - 1.2) * 0.05 * this.size; // body bobs against the wings
    this.group.quaternion.copy(this.swim.quaternion);
  }
  hitCircle() { return { center: this.swim.pos, r: this.radius * 0.75 }; }
  startle() { this.swim.excite = 1.6; this.swim.goalTimer = 0; }
  dispose() {
    this.group.removeFromParent();
    this.meshes.forEach((m) => m.material.dispose());
  }
}
