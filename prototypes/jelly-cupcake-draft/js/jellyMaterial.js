// jellyMaterial.js: the jelly's surface and its vertex deformation (owner: shader agent).
// Jelly mesh local frame: +Y up the bell axis, origin at the bell rim (y≈0), bell top y≈0.63,
// bell radius ≈0.48, tentacles from y≈0.02 down to y≈-0.19, face on +Z. Units: model units.
//
// How it moves
//   The drive values are pushed through two small springs every update and kept in a short history
//   (HN samples, HDT seconds apart), so the shader can read "the pulse a moment ago":
//   - bell spring (slightly underdamped): squeeze softens in and overshoots on the way back, so the
//     bell briefly opens a little wider than rest before settling;
//   - tentacle spring (loosely damped): rings a few times after each beat = the flutter;
//   - lag (and optional yaw) are recorded too, so tentacles trail with a delay that grows to the tips.
//   The bell reads the history with a delay that grows from the rim (leads) to the crown (follows),
//   which turns the contraction into a wave travelling up the bell.
//   Normals are rebuilt from the deformation itself (two extra deformed points per vertex).
//
// Mesh repair: the supplied tentacles have ragged open edges (sawtooth slivers, ~1200 boundary
//   vertices). On the first draw the geometry is analysed once (welded topology, boundary rings) and
//   a per-vertex smoothing offset is written into a small float texture read by gl_VertexID; the
//   shader applies it before deforming. The geometry itself is not modified.
import * as THREE from 'three';

const TW = 128;            // width of the per-vertex data texture
const HN = 8, HDT = 0.045; // history: 8 samples, 45 ms apart (0 .. 0.315 s back)

/* ---------- one-time geometry analysis: soften the ragged open edges of the tentacles ---------- */
function makeVertexData(g) {
  const pos = g.attributes.position, n = pos.count;
  const wmap = new Map(), W = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    if (!wmap.has(k)) wmap.set(k, wmap.size);
    W[i] = wmap.get(k);
  }
  const nw = wmap.size, idx = g.index ? g.index.array : null, E = new Map();
  const tris = idx ? idx.length : n;
  for (let t = 0; t < tris; t += 3) for (let e = 0; e < 3; e++) {
    let a = W[idx ? idx[t + e] : t + e], b = W[idx ? idx[t + (e + 1) % 3] : t + (e + 1) % 3];
    if (a > b) [a, b] = [b, a];
    const k = a * nw + b; E.set(k, (E.get(k) || 0) + 1);
  }
  const nb = Array.from({ length: nw }, () => []);
  const ring = new Uint8Array(nw).fill(255);
  for (const [k, c] of E) {
    const a = Math.floor(k / nw), b = k % nw;
    nb[a].push(b); nb[b].push(a);
    if (c === 1) ring[a] = ring[b] = 0; // open edge
  }
  for (let r = 1; r < 4; r++) for (let v = 0; v < nw; v++) if (ring[v] === r - 1) for (const u of nb[v]) if (ring[u] > r) ring[u] = r;
  const P = new Float32Array(nw * 3);
  for (let i = 0; i < n; i++) { P[W[i] * 3] = pos.getX(i); P[W[i] * 3 + 1] = pos.getY(i); P[W[i] * 3 + 2] = pos.getZ(i); }
  // Laplacian relaxation, strongest on the open edge, fading over 3 rings: pulls the sawtooth slivers in
  const WT = [0.6, 0.35, 0.15, 0.05], Q = P.slice(), T = new Float32Array(nw * 3);
  for (let it = 0; it < 25; it++) {
    for (let v = 0; v < nw; v++) {
      if (ring[v] > 3) continue;
      let x = 0, y = 0, z = 0; for (const u of nb[v]) { x += Q[u * 3]; y += Q[u * 3 + 1]; z += Q[u * 3 + 2]; }
      const c = nb[v].length, w = WT[ring[v]];
      for (let k = 0; k < 3; k++) T[v * 3 + k] = Q[v * 3 + k] + w * ([x, y, z][k] / c - Q[v * 3 + k]);
    }
    for (let v = 0; v < nw; v++) if (ring[v] <= 3) for (let k = 0; k < 3; k++) Q[v * 3 + k] = T[v * 3 + k];
  }
  const H = Math.ceil(n / TW), d = new Float32Array(TW * H * 4);
  for (let i = 0; i < n; i++) {
    const v = W[i];
    for (let k = 0; k < 3; k++) d[i * 4 + k] = Q[v * 3 + k] - P[v * 3 + k];
    d[i * 4 + 3] = ring[v] > 3 ? 0 : 1 - ring[v] / 4; // closeness to a (repaired) open edge
  }
  const tex = new THREE.DataTexture(d, TW, H, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return tex;
}

/* ---------- shader code ---------- */
const VERT_HEAD = /* glsl */`
uniform float uTime, uSquash, uFix;
uniform vec4 uHA[${HN}]; // bell spring, tentacle spring, lag.y, -
uniform vec4 uHB[${HN}]; // lag along local x, lag along local z
uniform highp sampler2D uVtx;
varying vec4 vJelly;     // x: tentacle (0 root .. 1 tip), y: face mask, z: crown mask, w: inner hollow
vec4 jHA(float d) { float k = clamp(d / ${HDT.toFixed(4)}, 0.0, ${(HN - 1).toFixed(1)} - 0.001); int i = int(k); return mix(uHA[i], uHA[i + 1], fract(k)); }
vec4 jHB(float d) { float k = clamp(d / ${HDT.toFixed(4)}, 0.0, ${(HN - 1).toFixed(1)} - 0.001); int i = int(k); return mix(uHB[i], uHB[i + 1], fract(k)); }
vec3 jellyDeform(vec3 p) {
  float h = p.y, r = length(p.xz);
  vec2 dir = r > 1e-4 ? p.xz / r : vec2(1.0, 0.0);
  float ang = atan(p.z, p.x);
  float hb = clamp(h, 0.0, 0.63), up = hb / 0.63;
  // bell: the squeeze starts at the rim and reaches the crown ~0.17 s later
  float s = jHA(0.17 * up * up * (3.0 - 2.0 * up)).x;
  // slight, slowly drifting asymmetry so no two beats look the same
  float wob = 1.0 + 0.16 * sin(2.0 * ang + uTime * 1.3) + 0.09 * sin(3.0 * ang - uTime * 0.85 + 1.7);
  float rimW = 1.0 - smoothstep(0.02, 0.5, hb);
  float squeeze = s * wob * (0.045 + 0.11 * rimW);
  // a slow, tiny breathing undulation over the bell surface
  float breathe = 0.006 * sin(uTime * 1.7 + 2.0 * ang + h * 6.0) * smoothstep(-0.02, 0.1, h);
  vec3 q = p;
  q.xz *= 1.0 - squeeze + breathe;
  // keep the volume plausible: narrowing pushes the crown up (rounded: most of it in the upper bell)
  q.y += s * 0.08 * up * (1.5 - 0.5 * up) * (0.94 + 0.06 * wob);
  // tentacles: 0 at the root .. 1 at the tip
  float t = smoothstep(0.025, -0.19, h);
  if (t > 0.0) {
    float t2 = t * t;
    float dl = 0.05 + 0.26 * t; // motion travels down the tentacle
    vec4 A = jHA(dl), B = jHB(dl);
    vec2 tng = vec2(-dir.y, dir.x);
    // per-tentacle sway (phases from the angle around the rim; integer multiples keep it seamless)
    float sw = 0.6 * sin(uTime * 1.9 - t * 2.6 + 3.0 * ang) + 0.4 * sin(uTime * 1.13 - t * 1.8 + 5.0 * ang + 1.3);
    // gentle curl: tips roll inward and up, breathing slowly at their own pace
    float curl = 0.55 + 0.45 * sin(uTime * 0.7 + 2.0 * ang + 0.8);
    curl *= 1.0 - 0.6 * clamp(A.y, 0.0, 1.0);
    // flutter: the loosely damped spring flares the tips on the beat and rings after it
    float fl = A.y;
    float radial = fl * 0.07 * t2 - curl * 0.045 * t2 + 0.012 * sin(uTime * 2.3 + 4.0 * ang - t * 3.0) * t2;
    vec3 dsp = vec3(dir.x * radial, 0.0, dir.y * radial);
    dsp.xz += tng * (sw * 0.026 + (A.y - s) * 0.02 * sin(3.0 * ang)) * t2;
    dsp.y += curl * 0.03 * t2 * t - fl * 0.02 * t;
    // trailing: delayed velocity, tips lift a little when dragged sideways
    vec2 lagH = B.xy;
    dsp.xz -= lagH * 0.11 * t2;
    dsp.y += -A.z * 0.045 * t + length(lagH) * 0.035 * t2;
    q += dsp;
  }
  q.y *= uSquash;
  q.xz *= inversesqrt(uSquash);
  return q;
}
`;

const VERT_NORMAL = /* glsl */`
  vec4 jFix = uFix > 0.5 ? texelFetch(uVtx, ivec2(gl_VertexID % ${TW}, gl_VertexID / ${TW}), 0) : vec4(0.0);
  vec3 jBase = position + jFix.xyz;
  vec3 jN0 = normalize(normal);
  vec3 jT1 = normalize(cross(jN0, abs(jN0.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 jT2 = cross(jN0, jT1);
  vec3 jPos = jellyDeform(jBase);
  vec3 jNrm = cross(jellyDeform(jBase + jT1 * 0.008) - jPos, jellyDeform(jBase + jT2 * 0.008) - jPos);
  vec3 objectNormal = dot(jNrm, jNrm) > 1e-14 ? normalize(jNrm) : jN0;
  {
    float r = length(jBase.xz);
    float front = r > 1e-4 ? jBase.z / r : 0.0;
    float face = smoothstep(0.45, 0.75, front) * smoothstep(0.08, 0.14, jBase.y) * (1.0 - smoothstep(0.38, 0.46, jBase.y));
    vJelly = vec4(
      smoothstep(0.025, -0.19, jBase.y),
      face,
      smoothstep(0.3, 0.5, jBase.y) * (1.0 - face),
      (1.0 - smoothstep(0.25, 0.36, r)) * smoothstep(-0.02, 0.06, jBase.y));
  }
  #ifdef USE_TANGENT
    vec3 objectTangent = vec3(tangent.xyz);
  #endif
`;

const FRAG_HEAD = /* glsl */`
uniform vec3 uRimColor, uTipColor, uInnerColor, uSheenColor;
uniform float uRim, uSheen;
varying vec4 vJelly; // x: tentacle (0 root .. 1 tip), y: face mask, z: crown mask, w: inner hollow
`;

const FRAG_COLOR = /* glsl */`
  #include <map_fragment>
  // tentacle tips: lighter, thinner-looking
  float jTip = smoothstep(0.3, 1.0, vJelly.x);
  diffuseColor.rgb = mix(diffuseColor.rgb, uTipColor, 0.3 * jTip);
  // inside of the bell, seen through the opening: a cooler, slightly deeper tint
  float jIn = gl_FrontFacing ? 0.0 : vJelly.w;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uInnerColor, 0.7 * jIn);
`;

const FRAG_LIGHT = /* glsl */`
  {
    vec3 jV = normalize(vViewPosition);
    float ndv = clamp(dot(normal, jV), 0.0, 1.0);
    float keep = 1.0 - 0.85 * vJelly.y; // the painted face stays as painted
    // body depth: a slightly deeper aqua band just inside the silhouette ...
    float band = smoothstep(0.15, 0.75, 1.0 - ndv) * keep;
    outgoingLight *= mix(vec3(1.0), vec3(0.82, 0.94, 1.0), band * (1.0 - 0.5 * jTip));
    // ... and soft light glowing through the very edge (a subsurface cue)
    float fr = pow(1.0 - ndv, 3.0);
    outgoingLight += uRimColor * fr * uRim * keep * (0.8 + 0.5 * vJelly.x);
    // a little extra light in the thin tips and the inner skirt
    outgoingLight += uRimColor * (0.07 * jTip + 0.05 * jIn);
    // a broad, soft sheen on the crown (the jelly-candy gloss), from the key light
    #if NUM_DIR_LIGHTS > 0
      vec3 jL = directionalLights[0].direction;
    #else
      vec3 jL = normalize(vec3(-0.35, 0.75, 0.55));
    #endif
    float nh = max(dot(normal, normalize(jL + jV)), 0.0);
    float sheen = 0.8 * pow(nh, 70.0) + 0.2 * pow(nh, 10.0);
    outgoingLight += uSheenColor * sheen * uSheen * vJelly.z * (gl_FrontFacing ? 1.0 : 0.0);
  }
  #include <opaque_fragment>
`;

export function makeJellyMaterial(src) {
  const m = new THREE.MeshStandardMaterial({ map: src.map, roughness: 0.5, metalness: 0, envMapIntensity: 0.55 });
  m.emissiveMap = src.map; m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = 0.28; // keep the pastel paint bright
  m.side = THREE.DoubleSide;

  const U = {
    uTime: { value: 0 }, uSquash: { value: 1 }, uFix: { value: 0 },
    uHA: { value: Array.from({ length: HN }, () => new THREE.Vector4()) },
    uHB: { value: Array.from({ length: HN }, () => new THREE.Vector4()) },
    uVtx: { value: new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType) },
    uRimColor: { value: new THREE.Color('#a6f0ff') },  // light aqua edge glow
    uTipColor: { value: new THREE.Color('#e2f8ff') },  // tentacle tips
    uInnerColor: { value: new THREE.Color('#b9e6f6') }, // inside of the bell
    uSheenColor: { value: new THREE.Color('#fffaf4') },
    uRim: { value: 0.5 }, uSheen: { value: 0.9 },
  };
  U.uVtx.value.needsUpdate = true;
  m.userData.jellyUniforms = U; // look knobs (colours/strengths), for tuning from the console
  let analysed = false;
  m.onBeforeRender = (renderer, scene, camera, geometry) => {
    if (analysed) return;
    analysed = true;
    U.uVtx.value = makeVertexData(geometry); U.uFix.value = 1;
  };

  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = VERT_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', VERT_NORMAL)
      .replace('#include <begin_vertex>', 'vec3 transformed = jPos;');
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader
      .replace('#include <map_fragment>', FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance = mix(totalEmissiveRadiance, uTipColor * ${m.emissiveIntensity.toFixed(3)}, 0.3 * jTip);`)
      .replace('#include <opaque_fragment>', FRAG_LIGHT);
  };

  /* ---------- driver: springs + history ---------- */
  const st = { t: null, s: 0, sv: 0, f: 0, fv: 0, rec: [] };
  const BELL_W = 2 * Math.PI * 2.1, BELL_Z = 0.42; // bell spring: soft, ~15 % overshoot
  const TENT_W = 2 * Math.PI * 3.0, TENT_Z = 0.16; // tentacle spring: rings 2-3 times = flutter
  function sampleAt(time) {
    const R = st.rec;
    if (time >= R[R.length - 1][0]) return R[R.length - 1];
    for (let i = R.length - 1; i > 0; i--) {
      const a = R[i - 1], b = R[i];
      if (time >= a[0]) { const k = (time - a[0]) / Math.max(1e-6, b[0] - a[0]); return a.map((v, j) => v + (b[j] - v) * k); }
    }
    return R[0];
  }
  return {
    material: m,
    /**
     * drive = {time, pulse, phase, lag: {x, y}, squash}
     * optional: yaw (rad, the yaw applied to the jelly's group, incl. spins) so trailing tentacles
     *           follow the screen-space lag correctly while the jelly is turned.
     */
    update(d) {
      const time = d.time;
      if (st.t === null || time < st.t || time - st.t > 1) { st.t = time; st.s = st.f = d.pulse; st.sv = st.fv = 0; st.rec = []; }
      let dt = Math.min(0.1, time - st.t); st.t = time;
      const nSub = Math.max(1, Math.ceil(dt / (1 / 240))); dt /= nSub;
      for (let i = 0; i < nSub; i++) {
        st.sv += (BELL_W * BELL_W * (d.pulse - st.s) - 2 * BELL_Z * BELL_W * st.sv) * dt; st.s += st.sv * dt;
        st.fv += (TENT_W * TENT_W * (d.pulse - st.f) - 2 * TENT_Z * TENT_W * st.fv) * dt; st.f += st.fv * dt;
      }
      const yaw = d.yaw ?? 0, lx = d.lag?.x ?? 0, ly = d.lag?.y ?? 0;
      st.rec.push([time, st.s, st.f, ly, lx * Math.cos(yaw), lx * Math.sin(yaw)]);
      while (st.rec.length > 2 && st.rec[1][0] < time - HN * HDT - 0.1) st.rec.shift();
      for (let k = 0; k < HN; k++) {
        const r = sampleAt(time - k * HDT);
        U.uHA.value[k].set(r[1], r[2], r[3], 0);
        U.uHB.value[k].set(r[4], r[5], 0, 0);
      }
      U.uTime.value = time; U.uSquash.value = d.squash ?? 1;
    },
    /**
     * CPU copy of the bell part of the vertex deformation (not the tentacles), for anything glued to
     * the bell surface (e.g. eyelid/highlight meshes over the painted face): maps a rest-pose point in
     * the jelly mesh's local frame to where the shader draws it this frame.
     */
    deformPoint(p, out = new THREE.Vector3()) {
      const h = p.y, ang = Math.atan2(p.z, p.x), time = U.uTime.value;
      const hb = Math.min(0.63, Math.max(0, h)), up = hb / 0.63;
      const k = Math.min(HN - 1.001, (0.17 * up * up * (3 - 2 * up)) / HDT), i = Math.floor(k);
      const s = U.uHA.value[i].x + (U.uHA.value[i + 1].x - U.uHA.value[i].x) * (k - i);
      const wob = 1 + 0.16 * Math.sin(2 * ang + time * 1.3) + 0.09 * Math.sin(3 * ang - time * 0.85 + 1.7);
      const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      const squeeze = s * wob * (0.045 + 0.11 * (1 - ss(0.02, 0.5, hb)));
      const breathe = 0.006 * Math.sin(time * 1.7 + 2 * ang + h * 6) * ss(-0.02, 0.1, h);
      const sq = U.uSquash.value, xz = (1 - squeeze + breathe) / Math.sqrt(sq);
      return out.set(p.x * xz, (h + s * 0.08 * up * (1.5 - 0.5 * up) * (0.94 + 0.06 * wob)) * sq, p.z * xz);
    },
  };
}
