// Candy-jelly jellyfish (draft D1, passed review round 3), as a module sharing the sea environment.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const JELLY_PRESETS = [
  { id: 'blue', name: 'ฟ้าคราม', color: '#62bdff', deep: '#1a3a9c' },
  { id: 'pink', name: 'ชมพูลูกอม', color: '#ff92cb', deep: '#922873' },
  { id: 'mint', name: 'มิ้นต์', color: '#72f0c9', deep: '#0f6f62' },
  { id: 'violet', name: 'ม่วง', color: '#bda4ff', deep: '#462a9a' },
  { id: 'peach', name: 'พีช', color: '#ffb67c', deep: '#a3402a' },
];

const COMMON = /* glsl */`
  uniform float uTime, uPhase, uSize;
  uniform vec3 uDrag;
  float pulse(float ph){ float x = fract(ph); return x < 0.28 ? smoothstep(0.0, 0.28, x) : 1.0 - smoothstep(0.28, 1.0, x); }
  float bellScale(float s, float k){ return 1.0 - 0.36*k*(0.3 + 0.7*s) + 0.08*(1.0-k)*s*s; }
`;
const FRAG = /* glsl */`
  uniform vec3 uColor, uDeep;
  uniform float uOpacity, uCanals, uSolid, uFlat;
  varying vec3 vN, vV; varying vec2 vUv; varying float vS, vD;
  void main(){
    vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
    vec3 v = normalize(vV);
    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 2.2);
    vec3 L = normalize(vec3(-0.45, 0.8, 0.6));
    vec3 h = normalize(L + v);
    float nh = max(dot(n, h), 0.0);
    float spec = pow(nh, 110.0) * 1.5 + pow(nh, 16.0) * 0.16;
    float canal = smoothstep(0.90, 1.0, cos(vUv.x * 6.2831853 * 8.0)) * (1.0 - vS) * uCanals;
    float rim = smoothstep(0.8, 1.0, vS) * uCanals;
    vec3 col = mix(uDeep, uColor, 0.30 + 0.70 * fres);
    col += uColor * (canal * 0.55 + rim * 0.5 + vD * 0.25);
    float back = gl_FrontFacing ? 1.0 : 0.55;
    col += vec3(1.0) * spec * back;
    float a = uOpacity * mix(0.20 + 0.80 * fres, 0.85 - 0.35 * vD, uFlat) + canal * 0.35 + rim * 0.35;
    col = mix(col, mix(uColor, vec3(1.0), 0.25 + 0.3 * vD), uFlat * 0.6);
    a = mix(a, 0.92, uSolid) * back + spec * 0.85 * back;
    a = clamp(a, 0.0, 1.0);
    gl_FragColor = vec4(col * a, a);
  }
`;
const BELL_VERT = /* glsl */`
  ${COMMON}
  uniform float uBellH;
  varying vec3 vN, vV; varying vec2 vUv; varying float vS, vD;
  void main(){
    vec3 p = position;
    float s = clamp(1.0 - p.y / uBellH, 0.0, 1.0);
    float k = pulse(uPhase - s * 0.20);
    p.xz *= bellScale(s, k);
    p.y *= 1.0 + 0.32 * k;
    float ang = atan(p.z, p.x);
    p.xz *= 1.0 + 0.03 * sin(ang * 4.0 + uTime * 1.3) * s;
    vS = s; vUv = uv; vD = 0.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const STRAND_VERT = /* glsl */`
  ${COMMON}
  uniform float uBellR, uBellH, uFrill, uWave;
  attribute vec4 aRoot;   // xyz root, w seed
  attribute float aLen;
  varying vec3 vN, vV; varying vec2 vUv; varying float vS, vD;
  void main(){
    vec3 r = aRoot.xyz;
    vec3 l = position - r;
    float L = -l.y;
    float d = clamp(L / aLen, 0.0, 1.0);
    float rootS = clamp(length(r.xz) / uBellR, 0.0, 1.0);
    // root rides the bell
    float kr = pulse(uPhase - 0.20 * clamp(1.0 - r.y / uBellH, 0.0, 1.0));
    r.xz *= bellScale(rootS, kr);
    r.y *= 1.0 + 0.32 * kr;
    // frilly oral arms
    if (uFrill > 0.0) {
      float ang = atan(l.z, l.x);
      l.xz *= 1.0 + uFrill * sin(L * 11.0 / uSize + ang * 2.0 + aRoot.w * 9.0) * (0.4 + 0.6 * d);
    }
    // travelling wave: phase lags with distance from the root
    float w = uTime * 2.1 + aRoot.w * 6.2831;
    float amp = uWave * uSize * pow(d, 1.15);
    float f1 = 1.7 + aRoot.w * 1.4, f2 = 1.3 + fract(aRoot.w * 7.3) * 1.2;
    vec3 off = vec3(sin(L * f1 / uSize - w) * amp, 0.0, cos(L * f2 / uSize - w * 0.85 + aRoot.w * 3.0) * amp);
    off.x += sin(L * 0.7 / uSize - uTime * 0.9 + aRoot.w * 11.0) * amp * 0.8;
    // contraction ripples down the strand, late
    float kd = pulse(uPhase - 0.12 - d * 0.55);
    vec2 outDir = length(r.xz) > 1e-4 ? normalize(r.xz) : vec2(0.0);
    off.xz -= outDir * kd * 0.30 * d * uSize * smoothstep(0.3, 0.8, rootS);
    l.y *= 1.0 - 0.10 * kd;
    // trail behind the motion
    off += uDrag * pow(d, 1.5) * L;
    vec3 q = r + l + off;
    vS = 0.5; vUv = vec2(0.0); vD = d;
    vec4 mv = modelViewMatrix * vec4(q, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

/* ================= geometry (unit size, scaled per jelly via group scale) ================= */
const BELL_R = 1.0, BELL_H = 0.82;
function bellGeometry() {
  const pts = [];
  const N = 28;
  for (let i = 0; i <= N; i++) {               // outer exumbrella, top -> rim
    const t = i / N, th = t * Math.PI * 0.5 * 1.04;
    pts.push(new THREE.Vector2(BELL_R * Math.sin(th) + 0.0001, BELL_H * Math.pow(Math.max(Math.cos(th), 0), 0.75)));
  }
  const lip = [[0.97, -0.03], [0.86, 0.05], [0.66, 0.2], [0.42, 0.33], [0.18, 0.4], [0.0001, 0.42]];
  for (const [x, y] of lip) pts.push(new THREE.Vector2(x * BELL_R, y * BELL_H)); // inner subumbrella
  return new THREE.LatheGeometry(pts.reverse(), 72);
}
function strandGeometry(roots, { len, rTop, rBot, radial, segs, jitter }) {
  const parts = roots.map(([x, y, z], i) => {
    const seed = Math.random();
    const L = len * (1 - jitter + Math.random() * jitter * 2);
    const g = new THREE.CylinderGeometry(rTop, rBot, L, radial, segs, true);
    g.translate(x, y - L / 2, z);
    const n = g.attributes.position.count;
    const root = new Float32Array(n * 4), al = new Float32Array(n);
    for (let k = 0; k < n; k++) { root.set([x, y, z, seed], k * 4); al[k] = L; }
    g.setAttribute('aRoot', new THREE.BufferAttribute(root, 4));
    g.setAttribute('aLen', new THREE.BufferAttribute(al, 1));
    return g;
  });
  return mergeGeometries(parts);
}
let GEO = null;
function gonadGeometry() {
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.TorusGeometry(0.2, 0.045, 10, 36, Math.PI * 1.4);
    g.rotateX(Math.PI / 2); g.rotateY(i * Math.PI / 2 + 0.6);
    g.translate(Math.cos(i * Math.PI / 2) * 0.3, BELL_H * 0.5, Math.sin(i * Math.PI / 2) * 0.3);
    parts.push(g);
  }
  return mergeGeometries(parts);
}
function geo() { if (!GEO) GEO = { bell: bellGeometry(), gonad: gonadGeometry() }; return GEO; }

const pulseJS = (ph) => { const x = ph - Math.floor(ph); return x < 0.28 ? smooth(0, 0.28, x) : 1 - smooth(0.28, 1, x); };
function smooth(a, b, x) { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); }
const UP = new THREE.Vector3(0, 1, 0);

export class Jelly {
  constructor(env, i) {
    this.kind = 'jelly';
    this.env = env;
    this.size = 0.55 + Math.random() * 0.5;
    this.radius = 1.1 * this.size;
    this.seed = Math.random() * 100;
    this.presetIndex = i;
    this.u = {
      uTime: { value: 0 }, uPhase: { value: Math.random() }, uSize: { value: 1 },
      uDrag: { value: new THREE.Vector3() }, uBellH: { value: BELL_H }, uBellR: { value: BELL_R },
    };
    const mk = (vert, side, extra) => new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: FRAG, side, transparent: true, depthWrite: false,
      premultipliedAlpha: true, blending: THREE.NormalBlending,
      uniforms: { ...this.u, uColor: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() },
        uOpacity: { value: 0.5 }, uCanals: { value: 0 }, uSolid: { value: 0 }, uFlat: { value: 0 }, uFrill: { value: 0 }, uWave: { value: 0.14 }, ...extra },
    });
    this.mats = {
      bellBack: mk(BELL_VERT, THREE.BackSide, { uCanals: { value: 1 } }),
      bellFront: mk(BELL_VERT, THREE.FrontSide, { uCanals: { value: 1 } }),
      gonad: mk(BELL_VERT, THREE.DoubleSide),
      arms: mk(STRAND_VERT, THREE.DoubleSide, { uFrill: { value: 0.6 }, uWave: { value: 0.12 }, uFlat: { value: 0.5 } }),
      tent: mk(STRAND_VERT, THREE.DoubleSide, { uWave: { value: 0.24 }, uFlat: { value: 1 } }),
    };
    const tentRoots = [];
    for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2; tentRoots.push([Math.cos(a) * 0.95, 0.0, Math.sin(a) * 0.95]); }
    const armRoots = [];
    for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + 0.4; armRoots.push([Math.cos(a) * 0.12, 0.3, Math.sin(a) * 0.12]); }
    const g = geo();
    this.strandGeos = [
      strandGeometry(tentRoots, { len: 4.0, rTop: 0.045, rBot: 0.022, radial: 6, segs: 64, jitter: 0.3 }),
      strandGeometry(armRoots, { len: 2.4, rTop: 0.15, rBot: 0.04, radial: 12, segs: 56, jitter: 0.15 }),
    ];
    this.group = new THREE.Group();
    this.meshes = [
      new THREE.Mesh(g.bell, this.mats.bellBack),
      new THREE.Mesh(this.strandGeos[0], this.mats.tent),
      new THREE.Mesh(this.strandGeos[1], this.mats.arms),
      new THREE.Mesh(g.gonad, this.mats.gonad),
      new THREE.Mesh(g.bell, this.mats.bellFront),
    ];
    this.meshes.forEach((m) => { m.frustumCulled = false; this.group.add(m); });
    this.group.scale.setScalar(this.size);
    env.scene.add(this.group);

    const b = env.bounds;
    this.pos = new THREE.Vector3(env.spawnX?.() ?? (Math.random() * 2 - 1) * b.hw * 0.7, (Math.random() * 2 - 1) * b.hh * 0.4, -2 + Math.random() * 3);
    this.vel = new THREE.Vector3();
    this.up = new THREE.Vector3(Math.random() - 0.5, 1, 0).normalize();
    this.wander = Math.random() * Math.PI * 2;
    this.goal = new THREE.Vector3(); this.goalTimer = 0; this.sinking = false;
    this.period = 1.6 + this.size * 0.9;
    this.prevK = 0;
    this.excite = 0;
    this.applyLook();
  }
  applyLook() {
    const s = this.env.state.jelly;
    const p = s.color === 'mix' ? JELLY_PRESETS[this.presetIndex % JELLY_PRESETS.length] : JELLY_PRESETS.find((x) => x.id === s.color);
    const op = THREE.MathUtils.lerp(0.95, 0.28, s.clarity);
    const solid = Math.max(0, 0.35 - s.clarity) * 1.6;
    for (const [key, m] of Object.entries(this.mats)) {
      m.uniforms.uColor.value.set(p.color);
      m.uniforms.uDeep.value.set(p.deep);
      let o = op, so = solid;
      if (key === 'gonad') { m.uniforms.uColor.value.offsetHSL(0.03, 0.05, 0.12); m.uniforms.uDeep.value.set(p.color); o = Math.min(1, op + 0.4); so = Math.max(solid, 0.3); }
      if (key === 'tent') o = Math.min(1, op + 0.3);
      if (key === 'arms') { m.uniforms.uDeep.value.set(p.color).offsetHSL(0, 0, -0.08); o = Math.min(1, op + 0.35); }
      m.uniforms.uOpacity.value = o; m.uniforms.uSolid.value = so;
    }
  }
  update(dt, t) {
    const { bounds, pointer, creatures } = this.env;
    const floor = (bounds.floor ?? -bounds.hh) + 2.4 * this.size;
    const ph = this.u.uPhase.value + dt / this.period * (this.sinking && this.excite < 0.3 ? 0.55 : 1) * (1 + this.excite * 1.6);
    this.u.uPhase.value = ph; this.u.uTime.value = t;
    const k = pulseJS(ph);
    const thrust = Math.max(0, k - this.prevK); this.prevK = k;
    this.excite = Math.max(0, this.excite - dt * 0.45);

    this.goalTimer -= dt;
    const mx = bounds.hw - 1.3 * this.size, my = bounds.hh - 1.6 * this.size;
    if (this.goalTimer <= 0 || this.goal.distanceTo(this.pos) < 0.8) {
      this.goal.set((Math.random() * 2 - 1) * mx, floor + Math.random() * Math.max(my - floor, 0), -2.5 + Math.random() * 4);
      this.goalTimer = 7 + Math.random() * 8;
    }
    this.wander += (Math.random() - 0.5) * dt * 1.2;
    const want = this.goal.clone().sub(this.pos);
    this.sinking = want.y < -0.6;
    want.y = Math.max(want.y, 0.4 * want.length());
    want.normalize();
    want.x += Math.sin(this.wander) * 0.25;
    if (this.pos.x > mx) want.x -= (this.pos.x - mx) * 3;
    if (this.pos.x < -mx) want.x += (-mx - this.pos.x) * 3;
    if (this.pos.y > my) { this.sinking = true; want.y -= (this.pos.y - my) * 2; }
    if (this.pos.y < floor + 0.5) want.y += (floor + 0.5 - this.pos.y) * 3;
    if (this.pos.z > 2) want.z -= 1; if (this.pos.z < -3) want.z += 1;
    if (pointer.active) {
      const away = this.pos.clone().sub(pointer.world); away.z = 0;
      const dist = away.length();
      if (dist < 2.6 * this.size + 0.8) { want.addScaledVector(away.normalize(), 2.5); this.excite = Math.max(this.excite, 0.6); }
    }
    for (const o of creatures) if (o !== this) {
      // on-screen distance from my bell+tentacles to the other's (closest points of two segments, sampled)
      const mine = this.avoidSegment(), theirs = o.avoidSegment ? o.avoidSegment() : { a: o.pos, b: o.pos, r: o.radius };
      let best = Infinity; const d = new THREE.Vector3();
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
        const p = mine.a.clone().lerp(mine.b, i / 4), q = theirs.a.clone().lerp(theirs.b, j / 4);
        const dd = p.sub(q).setZ(0); const l2 = dd.length(); if (l2 < best) { best = l2; d.copy(dd); }
      }
      d.setLength(best); const r = (mine.r + theirs.r) * 1.1;
      const l = d.length(); if (l < r && l > 1e-3) { d.multiplyScalar(1 / l); want.addScaledVector(d, (r - l) / r * 3); this.vel.addScaledVector(d, (r - l) / r * 1.6 * dt); this.goalTimer = Math.min(this.goalTimer, 1.5); }
    }
    want.normalize();
    const maxTilt = this.excite > 0.8 ? 0.9 : 0.45;
    capTilt(want, maxTilt);
    this.up.lerp(want, 1 - Math.exp(-dt * (0.55 + this.excite))).normalize();
    capTilt(this.up, maxTilt + 0.1);

    const effort = this.sinking && this.excite < 0.3 ? 0.18 : 1;
    this.vel.addScaledVector(this.up, thrust * 1.15 * effort * (0.75 + this.size * 0.4) * (1 + this.excite));
    this.vel.y -= (this.sinking ? 0.32 : 0.10) * dt;
    this.vel.multiplyScalar(Math.exp(-dt * 1.1));
    this.pos.addScaledVector(this.vel, dt);
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -bounds.hw + 0.9 * this.size, bounds.hw - 0.9 * this.size);
    this.pos.y = THREE.MathUtils.clamp(this.pos.y, Math.min(floor, bounds.hh - 1.25 * this.size), bounds.hh - 1.25 * this.size);

    this.group.position.copy(this.pos);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, this.up);
    const roll = new THREE.Quaternion().setFromAxisAngle(UP, Math.sin(t * 0.25 + this.seed) * 0.6);
    this.group.quaternion.copy(q.multiply(roll));
    const local = this.vel.clone().multiplyScalar(-0.22 / this.size).applyQuaternion(this.group.quaternion.clone().invert());
    local.clampLength(0, 0.3);
    this.u.uDrag.value.lerp(local, 1 - Math.exp(-dt * 3));
  }
  /** Bell plus hanging tentacles, for others to keep clear of. */
  avoidSegment() {
    return { a: this.pos.clone().addScaledVector(this.up, 0.4 * this.size), b: this.pos.clone().addScaledVector(this.up, -3.4 * this.size), r: 1.45 * this.size };
  }
  setRenderSlot(slot) { this.meshes.forEach((m, k) => (m.renderOrder = slot * 10 + k)); }
  hitCircle() { return { center: this.pos.clone().addScaledVector(this.up, BELL_H * 0.4 * this.size), r: this.size * 1.3 }; }
  startle() { this.excite = 1.5; this.up.set(Math.random() - 0.5, 1, 0).normalize(); }
  dispose() {
    this.group.removeFromParent();
    this.strandGeos.forEach((g) => g.dispose());
    Object.values(this.mats).forEach((m) => m.dispose());
  }
}

function capTilt(v, max) {
  if (Math.acos(THREE.MathUtils.clamp(v.y, -1, 1)) <= max) return;
  const hz = Math.hypot(v.x, v.z);
  if (hz < 1e-6) { v.set(Math.sin(max), Math.cos(max), 0); return; }
  v.set((v.x / hz) * Math.sin(max), Math.cos(max), (v.z / hz) * Math.sin(max));
}
