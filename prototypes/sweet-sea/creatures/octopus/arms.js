// arms.js: the eight chubby custard arms (procedural tubes, one draw call) and their suckers (one
// instanced draw call). Everything is in the body's local frame (dome frame: +Y up, face +Z).
//
// Each arm is a chain of NS segments rebuilt every frame (on the CPU; the tube round it is swept in
// the vertex shader) from two sources, blended per arm:
//   1. a soft pose (forward kinematics): the angle from straight down (θ, 0 = down, π/2 = straight
//      out, more = up) runs from the root angle to the tip angle along the arm, plus a curl that grows
//      toward the tip, an idle undulation and a sideways sway. Root and tip angles follow their targets
//      on separate springs (the tip slower and looser), so a sudden sweep travels down the arm like a
//      whip and the tips overshoot and settle.
//   2. a guide path (for placing an arm in the world: draped over the teacup rim, a foot on the
//      taskbar, reaching for sugar or the cursor, waving): a smooth curve through given points,
//      walked along at the arm's length; if the path is shorter than the arm the rest curls up.
// Then: trailing (the chain is dragged back by the body's velocity, more toward the tip), a push out
// of the pudding, and a pass that keeps every segment at its length. The tube is swept along the
// chain with parallel-transported frames so the suckers stay on the underside (oral side).
import * as THREE from 'three';

export const N_ARMS = 8;
export const ROOT_R = 0.2, ROOT_Y = 0.04;
export const ARM_LEN = 0.43;
const NS = 22, NR = 14, NCAP = 5;
const RINGS = NS + 1 + NCAP;
const SUCK = [0.16, 0.28, 0.4, 0.52, 0.63, 0.74, 0.83];
const RAD_K = [];
const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// chubby radius along the arm (s 0 root .. 1 tip)
export function armRadius(s) {
  return 0.1 * (1 - 0.54 * Math.pow(s, 1.3)) * (1 + 0.08 * Math.sin(Math.PI * Math.min(1, s * 1.6)));
}
const POW_K = [];
for (let k = 0; k <= NS; k++) { RAD_K.push(armRadius(k / NS)); POW_K.push(Math.pow(k / NS, 1.4)); } // per chain point, for the per-frame chain

// pudding underside / sides, for pushing the arms out of the head (rest pose, dome local)
function domeR(y) {
  if (y < 0.08) return 0.31 + 0.1 * smooth(-0.01, 0.08, y);
  return 0.413 - 0.13 * smooth(0.08, 0.58, y);
}

function springStep(s, target, w, z, dt) { s.v += (w * w * (target - s.x) - 2 * z * w * s.v) * dt; s.x += s.v * dt; }

export function makeArms() {
  /* ---------- per-arm state ---------- */
  const arms = [];
  for (let i = 0; i < N_ARMS; i++) {
    const a = TAU * (i + 0.5) / N_ARMS; // around from +Z (front) toward +X
    const h = Math.sin(i * 12.9898) * 43758.5453, rnd = h - Math.floor(h);
    arms.push({
      i, a,
      R: new THREE.Vector3(Math.sin(a), 0, Math.cos(a)),   // outward
      T: new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)),  // around
      len: ARM_LEN * (0.95 + 0.1 * rnd), ph: rnd * TAU, ph2: (rnd * 7.3) % TAU,
      th0: { x: 0.5, v: 0 }, th1: { x: 0.6, v: 0 }, curl: { x: 0.8, v: 0 }, side: { x: 0, v: 0 },
      w: 0, // guide path weight (smoothed)
      P: Array.from({ length: NS + 1 }, () => new THREE.Vector3()),
      Q: Array.from({ length: NS + 1 }, () => new THREE.Vector3()),
      Tn: Array.from({ length: NS + 1 }, () => new THREE.Vector3()),
      Nn: Array.from({ length: NS + 1 }, () => new THREE.Vector3()),
      Bn: Array.from({ length: NS + 1 }, () => new THREE.Vector3()),
    });
  }

  /* ---------- tube geometry ---------- */
  // The CPU walks the chains and their frames; the tube is swept round them in the vertex shader
  // (SWEEP_BEGIN) from a small float texture: per arm and chain point, the centre, N, B and T.
  const vPerArm = RINGS * NR, NP = NS + 1, FROW = N_ARMS * NP * 4;
  const pos = new Float32Array(N_ARMS * vPerArm * 3), nrm = new Float32Array(pos.length), col = new Float32Array(pos.length);
  const aArm = new Float32Array(pos.length);
  const frameData = new Float32Array(N_ARMS * NP * 4 * 4);
  const frameTex = new THREE.DataTexture(frameData, N_ARMS * NP, 4, THREE.RGBAFormat, THREE.FloatType);
  frameTex.minFilter = frameTex.magFilter = THREE.NearestFilter; frameTex.generateMipmaps = false;
  const idx = [];
  const top = new THREE.Color('#ee9f3a'), oral = new THREE.Color('#fcd38a'), tipC = new THREE.Color('#fbc469'), rootC = new THREE.Color('#e3963a'), c = new THREE.Color();
  for (let i = 0; i < N_ARMS; i++) {
    const base = i * vPerArm;
    for (let k = 0; k < RINGS; k++) {
      const s = Math.min(1, k / NS);
      for (let j = 0; j < NR; j++) {
        const phi = j / NR * TAU, cs = Math.cos(phi);
        // a baked-custard top that warms toward the root (tucked under the bell), lighter toward the tips,
        // a creamy underside
        c.copy(top).lerp(rootC, 0.5 * (1 - smooth(0.0, 0.3, s))).lerp(tipC, smooth(0.55, 1, s) * 0.7).lerp(oral, smooth(0.05, 0.7, cs) * smooth(0.0, 0.1, s));
        col.set([c.r, c.g, c.b], (base + k * NR + j) * 3);
        aArm.set([i, k, j], (base + k * NR + j) * 3);
        if (k < RINGS - 1) {
          const a0 = base + k * NR + j, a1 = base + k * NR + (j + 1) % NR, b0 = a0 + NR, b1 = a1 + NR;
          idx.push(a0, a1, b0, a1, b1, b0);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  // (position / normal are only filled on the CPU when something raycasts the arms)
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aArm', new THREE.BufferAttribute(aArm, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.1, 0), 1.0);

  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.4, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.2,
    sheen: 0.35, sheenColor: new THREE.Color('#ffe9b0'), sheenRoughness: 0.5, envMapIntensity: 0.45,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFrames = { value: frameTex };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aArm; // arm, ring (past ${NS}: the round tip cap), angle step round the ring
uniform sampler2D uFrames; // rows: centre, N (oral side), B, T; one texel per arm and chain point
float armRadius(float s) { return 0.1 * (1.0 - 0.54 * pow(s, 1.3)) * (1.0 + 0.08 * sin(PI * min(1.0, s * 1.6))); }`)
      .replace('#include <beginnormal_vertex>', `
  vec3 transformed, objectNormal;
  {
    int k = int(aArm.y + 0.5), kc = min(k, ${NS}), col = int(aArm.x + 0.5) * ${NP} + kc;
    vec3 C = texelFetch(uFrames, ivec2(col, 0), 0).xyz, N = texelFetch(uFrames, ivec2(col, 1), 0).xyz;
    vec3 B = texelFetch(uFrames, ivec2(col, 2), 0).xyz, T = texelFetch(uFrames, ivec2(col, 3), 0).xyz;
    float r, cap = 0.0;
    if (k <= ${NS}) r = armRadius(float(k) / ${NS}.0);
    else {
      float rTip = armRadius(1.0);
      cap = float(k - ${NS}) / ${NCAP}.0 * PI * 0.5;
      C += T * rTip * sin(cap); r = rTip * cos(cap) + 1e-4;
    }
    float phi = aArm.z / ${NR}.0 * PI2, cs = cos(phi), sn = sin(phi);
    float flat_ = 1.0 - 0.1 * max(0.0, cs); // a slightly flatter underside
    transformed = C + r * (cs * flat_ * N + sn * B);
    objectNormal = normalize(cos(cap) * (cs / flat_ * N + sn * B) + sin(cap) * T);
  }`)
      .replace('#include <begin_vertex>', '');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance = diffuseColor.rgb * 0.08;`)
      .replace('#include <opaque_fragment>', `
        { float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          // a soft caramel shade toward the silhouette (the arm reads round, not see-through) and a thin warm rim
          outgoingLight *= 1.0 - 0.22 * smoothstep(0.55, 0.05, ndv);
          outgoingLight += vec3(1.0, 0.8, 0.5) * pow(1.0 - ndv, 4.0) * 0.16;
          float L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)), knee = 0.72;
          if (L > knee) outgoingLight *= (knee + (L - knee) / (1.0 + (L - knee) / 0.45)) / L;
          L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
          outgoingLight = max(vec3(0.0), L + (outgoingLight - L) * 1.12); }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'octo-arms-3';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'arms';
  let meshStale = true;
  mesh.raycast = function (rc, hits) { if (meshStale) { for (const A of arms) sweep(A); meshStale = false; } THREE.Mesh.prototype.raycast.call(this, rc, hits); };

  /* ---------- suckers ---------- */
  const sGeo = new THREE.LatheGeometry([
    [0.0, 0.18], [0.35, 0.22], [0.6, 0.42], [0.86, 0.62], [1.0, 0.45], [1.02, 0.1], [0.9, -0.4],
  ].map(([x, y]) => new THREE.Vector2(x, y)), 8);
  {
    const p = sGeo.attributes.position, sc = new Float32Array(p.count * 3), rimC = new THREE.Color('#fff1cf'), inC = new THREE.Color('#ffc6a8');
    for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getZ(i)); c.copy(inC).lerp(rimC, smooth(0.45, 0.85, r)); sc.set([c.r, c.g, c.b], i * 3); }
    sGeo.setAttribute('color', new THREE.BufferAttribute(sc, 3));
  }
  const sMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, clearcoat: 0.3, clearcoatRoughness: 0.3, envMapIntensity: 0.45, emissive: '#ffe3c0', emissiveIntensity: 0.12 });
  const suckers = new THREE.InstancedMesh(sGeo, sMat, N_ARMS * SUCK.length);
  suckers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  suckers.raycast = () => {}; suckers.frustumCulled = false;
  suckers.name = 'suckers';

  /* ---------- scratch ---------- */
  const v = new THREE.Vector3(), d = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), root = new THREE.Vector3();
  const dense = Array.from({ length: 96 }, () => new THREE.Vector3()), denseL = new Float32Array(96);
  const mtx = new THREE.Matrix4(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
  const basis = new THREE.Matrix4();

  // smooth curve through the guide points: centripetal Catmull-Rom, the same curve as
  // THREE.CatmullRomCurve3(pts, false, 'centripetal').getPoint(t), with each span's cubic set up once
  // instead of once per sample
  const ext0 = new THREE.Vector3(), ext3 = new THREE.Vector3(), cub = new Float64Array(12);
  let cubSpan = -1;
  function spanCubic(pts, i) {
    const l = pts.length;
    const p0 = i > 0 ? pts[i - 1] : ext0.subVectors(pts[0], pts[1]).add(pts[0]);
    const p1 = pts[i], p2 = pts[i + 1];
    const p3 = i + 2 < l ? pts[i + 2] : ext3.subVectors(pts[l - 1], pts[l - 2]).add(pts[l - 1]);
    let dt0 = Math.pow(p0.distanceToSquared(p1), 0.25), dt1 = Math.pow(p1.distanceToSquared(p2), 0.25), dt2 = Math.pow(p2.distanceToSquared(p3), 0.25);
    if (dt1 < 1e-4) dt1 = 1.0;
    if (dt0 < 1e-4) dt0 = dt1;
    if (dt2 < 1e-4) dt2 = dt1;
    for (let c = 0; c < 3; c++) {
      const x0 = p0.getComponent(c), x1 = p1.getComponent(c), x2 = p2.getComponent(c), x3 = p3.getComponent(c);
      const t1 = ((x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1) * dt1;
      const t2 = ((x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2) * dt1;
      cub[c * 4] = x1; cub[c * 4 + 1] = t1; cub[c * 4 + 2] = -3 * x1 + 3 * x2 - 2 * t1 - t2; cub[c * 4 + 3] = 2 * x1 - 2 * x2 + t1 + t2;
    }
  }
  function curvePoint(pts, t, out) {
    const l = pts.length, p = (l - 1) * t;
    let i = Math.floor(p), w = p - i;
    if (w === 0 && i === l - 1) { i = l - 2; w = 1; }
    if (i !== cubSpan) { spanCubic(pts, i); cubSpan = i; }
    const w2 = w * w, w3 = w2 * w;
    return out.set(cub[0] + cub[1] * w + cub[2] * w2 + cub[3] * w3, cub[4] + cub[5] * w + cub[6] * w2 + cub[7] * w3, cub[8] + cub[9] * w + cub[10] * w2 + cub[11] * w3);
  }
  // → dense polyline with cumulative lengths
  function guideChain(A, pts, curlUp, out) {
    cubSpan = -1;
    const n = dense.length;
    let L = 0;
    for (let k = 0; k < n; k++) {
      curvePoint(pts, k / (n - 1), dense[k]);
      if (k) L += dense[k].distanceTo(dense[k - 1]);
      denseL[k] = L;
    }
    const seg = A.len / NS;
    let j = 1;
    out[0].copy(dense[0]);
    const endDir = tmpA.copy(dense[n - 1]).sub(dense[n - 2]).normalize();
    const axis = tmpB.copy(endDir).cross(curlUp); if (axis.lengthSq() < 1e-6) axis.copy(A.T); axis.normalize();
    for (let k = 1; k <= NS; k++) {
      const want = k * seg;
      if (want <= L) {
        while (j < n - 1 && denseL[j] < want) j++;
        const f = (want - denseL[j - 1]) / Math.max(1e-6, denseL[j] - denseL[j - 1]);
        out[k].copy(dense[j - 1]).lerp(dense[j], f);
      } else {
        // past the end of the path: the tip curls (a tight spiral of radius ~0.06)
        const extra = want - L, ang = Math.min(extra / 0.065, 4.2);
        d.copy(endDir).applyAxisAngle(axis, ang);
        out[k].copy(out[k - 1]).addScaledVector(d, seg);
      }
    }
  }

  /**
   * ctx: {
   *   time, dt,
   *   pose: {spread, tip, curl, wave, waveSpeed, side, snap},   targets for every arm (radians)
   *   perArm?: [{dSpread, dTip, dCurl, dSide, wave}]             optional per-arm additions
   *   guide?: [{w, rate?, pts: Vector3[] (local; the root is prepended), curlUp: Vector3}|null]
   *   lag: Vector3  body velocity in the local frame (model units/s), for trailing
   *   rootOf(rest: Vector3, out): Vector3                         rest → deformed (glues roots to the wobble)
   * }
   */
  function update(dt, ctx) {
    const { time, pose } = ctx;
    const snap = pose.snap ?? 0;
    const lagx = clamp(ctx.lag?.x ?? 0, -2.5, 2.5), lagy = clamp(ctx.lag?.y ?? 0, -3, 3), lagz = clamp(ctx.lag?.z ?? 0, -2.5, 2.5);
    for (const A of arms) {
      const pa = ctx.perArm?.[A.i];
      const nz = 0.09 * Math.sin(time * 0.53 + A.ph) + 0.06 * Math.sin(time * 0.91 + A.ph2);
      const w0 = TAU * 2.1 * (1 + 1.3 * snap), w1 = TAU * 1.25 * (1 + 1.0 * snap);
      const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
      for (let q = 0; q < n; q++) {
        springStep(A.th0, pose.spread + nz + (pa?.dSpread ?? 0), w0, 0.62, h);
        springStep(A.th1, pose.tip + nz * 1.4 + (pa?.dTip ?? 0), w1, 0.36, h);
        springStep(A.curl, pose.curl + 0.25 * Math.sin(time * 0.4 + A.ph2) + (pa?.dCurl ?? 0), TAU * 1.0, 0.7, h);
        springStep(A.side, (pose.side ?? 0) + (pa?.dSide ?? 0) + 0.12 * Math.sin(time * 0.37 + A.ph), TAU * 1.3, 0.5, h);
      }
      // root on the (wobbling) underside
      ctx.rootOf(v.set(A.R.x * ROOT_R, ROOT_Y, A.R.z * ROOT_R), root);
      const P = A.P, seg = A.len / NS;
      const wave = (pose.wave ?? 0) + (pa?.wave ?? 0), ws = pose.waveSpeed ?? 1.6;
      P[0].copy(root);
      for (let k = 1; k <= NS; k++) {
        const s = k / NS;
        const th = A.th0.x + (A.th1.x - A.th0.x) * POW_K[k] + A.curl.x * s * s * s
          + wave * 0.55 * Math.sin(time * ws * TAU * 0.5 - s * 3.4 + A.ph) * s;
        const ps = A.side.x * s + wave * 0.3 * Math.sin(time * ws * TAU * 0.42 + A.ph2 - s * 2.6) * s;
        const ct = Math.cos(th), st = Math.sin(th), cp = Math.cos(ps), sp = Math.sin(ps);
        d.set(st * A.R.x * cp + sp * A.T.x, -ct * cp, st * A.R.z * cp + sp * A.T.z);
        P[k].copy(P[k - 1]).addScaledVector(d, seg);
      }
      // blend toward the guide path
      const G = ctx.guide?.[A.i];
      const wT = G ? G.w : 0;
      A.w += (wT - A.w) * (1 - Math.exp(-dt * (G?.rate ?? 6)));
      if (A.w > 0.002 && G?.pts) {
        guideChain(A, [root.clone(), ...G.pts], G.curlUp ?? Y, A.Q);
        const w = smooth(0, 1, A.w);
        for (let k = 1; k <= NS; k++) P[k].lerp(A.Q[k], w);
      }
      // trailing: dragged back by the body's motion, mostly toward the tips
      const drag = 0.15 * (1 - 0.8 * A.w);
      for (let k = 1; k <= NS; k++) {
        const s = k / NS, f = drag * s * s;
        P[k].x -= lagx * f; P[k].y -= lagy * f * 0.8; P[k].z -= lagz * f;
      }
      // keep out of the pudding, keep segment lengths (twice: the push can stretch things)
      for (let it = 0; it < 2; it++) {
        for (let k = 1; k <= NS; k++) {
          const p = P[k], rad = RAD_K[k] * 0.85;
          if (p.y > -rad * 0.5) {
            const r = Math.hypot(p.x, p.z), R = domeR(p.y) + rad;
            if (r < R && p.y < 0.62) {
              const outR = R - r, down = p.y + rad * 0.5;
              if (down < outR) p.y -= down;
              else if (r > 1e-4) { p.x *= R / r; p.z *= R / r; }
            }
          }
        }
        for (let k = 1; k <= NS; k++) {
          d.copy(P[k]).sub(P[k - 1]); const l = d.length();
          if (l > 1e-6) P[k].copy(P[k - 1]).addScaledVector(d, seg / l);
        }
      }
      // frames: tangents, then the oral side transported along the chain
      for (let k = 0; k <= NS; k++) {
        const a = P[Math.max(0, k - 1)], b = P[Math.min(NS, k + 1)];
        A.Tn[k].copy(b).sub(a).normalize();
      }
      A.Nn[0].copy(A.T).cross(A.Tn[0]);
      for (let k = 0; k <= NS; k++) {
        const N = A.Nn[k];
        if (k) N.copy(A.Nn[k - 1]);
        N.addScaledVector(A.Tn[k], -N.dot(A.Tn[k]));
        if (N.lengthSq() < 1e-8) N.copy(Y).cross(A.Tn[k]);
        N.normalize();
        A.Bn[k].copy(A.Tn[k]).cross(N);
      }
      // the frames to the shader, which sweeps the tube round them
      for (let k = 0, o = A.i * NP * 4; k <= NS; k++, o += 4) {
        P[k].toArray(frameData, o); A.Nn[k].toArray(frameData, o + FROW); A.Bn[k].toArray(frameData, o + 2 * FROW); A.Tn[k].toArray(frameData, o + 3 * FROW);
      }
      // suckers on the oral side
      for (let q = 0; q < SUCK.length; q++) {
        const s = SUCK[q], kf = s * NS, k0 = Math.floor(kf), f = kf - k0, k1 = Math.min(NS, k0 + 1);
        const r = armRadius(s) * (1 - 0.16) * 0.86;
        const side = (q % 2 ? 1 : -1) * 0.22 * smooth(0.5, 0.15, s); // a hint of two rows near the root
        tmpA.copy(A.Nn[k0]).lerp(A.Nn[k1], f).normalize();
        tmpB.copy(A.Bn[k0]).lerp(A.Bn[k1], f).normalize();
        const nn = d.copy(tmpA).multiplyScalar(Math.cos(side)).addScaledVector(tmpB, Math.sin(side));
        const tt = v.copy(A.Tn[k0]).lerp(A.Tn[k1], f).normalize();
        nn.addScaledVector(tt, -nn.dot(tt)).normalize();
        const c0 = tmpA.copy(P[k0]).lerp(P[k1], f).addScaledVector(nn, r);
        const bb = tmpB.copy(nn).cross(tt).normalize();
        basis.makeBasis(bb, nn, tt);
        quat.setFromRotationMatrix(basis);
        const rs = armRadius(s) * 0.4;
        scl.set(rs, rs * 0.5, rs);
        suckers.setMatrixAt(A.i * SUCK.length + q, mtx.compose(c0, quat, scl));
      }
    }
    frameTex.needsUpdate = true; meshStale = true;
    suckers.instanceMatrix.needsUpdate = true;
  }

  // the tube on the CPU, the same sweep the shader does (only for raycasts)
  function sweep(A) {
    const P = A.P;
    {
      const base = A.i * vPerArm;
      const rTip = armRadius(1);
      for (let k = 0; k < RINGS; k++) {
        let C, T, N, B, r, cap = 0;
        if (k <= NS) { C = P[k]; T = A.Tn[k]; N = A.Nn[k]; B = A.Bn[k]; r = armRadius(k / NS); }
        else {
          const u = (k - NS) / NCAP, be = u * Math.PI / 2;
          C = tmpA.copy(P[NS]).addScaledVector(A.Tn[NS], rTip * Math.sin(be)); T = A.Tn[NS]; N = A.Nn[NS]; B = A.Bn[NS];
          r = rTip * Math.cos(be) + 1e-4; cap = be;
        }
        for (let j = 0; j < NR; j++) {
          const phi = j / NR * TAU, cs = Math.cos(phi), sn = Math.sin(phi);
          const flat = 1 - 0.1 * Math.max(0, cs); // a slightly flatter underside
          const o = (base + k * NR + j) * 3;
          pos[o] = C.x + r * (cs * flat * N.x + sn * B.x);
          pos[o + 1] = C.y + r * (cs * flat * N.y + sn * B.y);
          pos[o + 2] = C.z + r * (cs * flat * N.z + sn * B.z);
          const cc = Math.cos(cap), sc = Math.sin(cap);
          const nx = cc * (cs / flat * N.x + sn * B.x), ny = cc * (cs / flat * N.y + sn * B.y), nz2 = cc * (cs / flat * N.z + sn * B.z);
          const tx = nx + sc * T.x, ty = ny + sc * T.y, tz = nz2 + sc * T.z, il = 1 / Math.hypot(tx, ty, tz);
          nrm[o] = tx * il; nrm[o + 1] = ty * il; nrm[o + 2] = tz * il;
        }
      }
    }
  }

  return {
    mesh, suckers, arms, update,
    tip: (i, out = new THREE.Vector3()) => out.copy(arms[i].P[NS]).addScaledVector(arms[i].Tn[NS], armRadius(1) * 0.6),
    point: (i, s, out = new THREE.Vector3()) => out.copy(arms[i].P[Math.round(clamp(s, 0, 1) * NS)]),
    restRoot: (i, out = new THREE.Vector3()) => out.set(arms[i].R.x * ROOT_R, ROOT_Y, arms[i].R.z * ROOT_R),
  };
}
