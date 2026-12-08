// body.js: the crepe manta's body (procedural): a wide, gently curved diamond of thin crepe with a
// soft rounded head, two rolled cephalic fins (little crepe rolls) and a ribbon tail of strawberry
// sauce.
//
// Frame: nose +X, wings along ±Z (half span HALF), back +Y. The origin is the middle of the body.
// The surface is one closed grid: span parameter s ∈ [−1, 1] (z = s·HALF) × the angle θ round the
// chord (0 = leading edge, π/2 the back, π the trailing edge, 3π/2 the belly). Thick and blunt at
// the head, crepe-thin toward the wing tips, a soft rounded edge everywhere.
//
// Vertex shader (all from the rest position, so the paint follows every deformation):
//   flap    a slow travelling wave from the body out to the wing tips (the tip lags the root, the
//           trailing edge lags the leading edge), amplitude uFlap, phase uPhase
//   lift    the wings held up a little in a glide (uLift), drooped over the crepe stack at home (uDroop)
//   asym    one wing up, the other down (uAsym, banking)
//   ripple  slow ripples running along the wing edges (asleep at home, uRipple)
// The head (|s| < 0.18) stays rigid, so the eyes and the rolls can ride on it as plain children.
// Fragment: crepe lace on the back, a pale underside, a dusting of powdered sugar, a zigzag of
// strawberry sauce, blush, and a wide gentle smile that opens into a little "o" while scooping.
import * as THREE from 'three';
import { CREPE_GLSL, TONE_GLSL } from './crepe.js';

export const HALF = 0.7;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------- planform and thickness (shared with the eye placement) ---------- */
// leading / trailing edge x at |s| = a; the head pokes forward a little between the rolls
const xLead = (a) => 0.29 * (1 - a ** 2.0) - 0.2 * a ** 2.0 + 0.03 * Math.exp(-((a / 0.16) ** 2));
const xTrail = (a) => -0.33 + 0.13 * a + 0.1 * Math.sin(Math.PI * Math.min(1, a ** 0.9)) * (1 - 0.3 * a);
// a point on the rest surface: s span, th angle round the chord
export function surfacePoint(s, th, out = new THREE.Vector3()) {
  const a = Math.min(1, Math.abs(s));
  const round = Math.sqrt(Math.max(0, 1 - a ** 3)); // rounded wing tips
  const xl = xLead(a), xt = xTrail(a);
  const xm = (xl + xt) / 2, hc = ((xl - xt) / 2) * round;
  const c = Math.cos(th), sn = Math.sin(th);
  const x = xm + hc * c;
  // thickness: a soft blunt head, a crepe-thin wing
  const body = Math.exp(-((a / 0.27) ** 2));
  const p = 0.5 + 0.22 * smooth(0, 0.4, a); // < 1: blunt (the face has a front, the wing a rounded rim)
  // the leading half of the wing stays a soft rolled edge; the trailing half thins to crepe
  const prof = Math.pow(Math.abs(sn), p) * (1 + 0.28 * c * body + 0.32 * c * (1 - body));
  const h = (0.085 * body + 0.008 + 0.011 * (1 - a * a)) * prof;
  const top = sn >= 0 ? 1 : -0.55;
  // camber: the wings curve down a little (a soft cape), the head domes up
  const yc = -0.07 * a * a + 0.012 * body;
  return out.set(x, yc + h * top, s * HALF);
}

function buildBody() {
  const NS = 150, NT = 76;
  const pos = new Float32Array((NS + 1) * (NT + 1) * 3), sp = new Float32Array((NS + 1) * (NT + 1) * 2);
  const v = new THREE.Vector3();
  let k = 0;
  for (let i = 0; i <= NS; i++) {
    const u = (i / NS) * 2 - 1;
    const s = Math.sin((u * Math.PI) / 2) * (0.6 + 0.4 * Math.abs(u)) + u * (1 - (0.6 + 0.4 * Math.abs(u))); // denser near the tips
    for (let j = 0; j <= NT; j++) {
      const th = (j / NT) * Math.PI * 2;
      surfacePoint(s, th, v);
      pos[k * 3] = v.x; pos[k * 3 + 1] = v.y; pos[k * 3 + 2] = v.z;
      sp[k * 2] = s; sp[k * 2 + 1] = th;
      k++;
    }
  }
  const idx = [];
  for (let i = 0; i < NS; i++) for (let j = 0; j < NT; j++) {
    const a = i * (NT + 1) + j, b = a + NT + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSP', new THREE.BufferAttribute(sp, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // the seam at θ = 0 / 2π: average the two copies' normals so the leading edge has no crease
  const n = g.attributes.normal;
  for (let i = 0; i <= NS; i++) {
    const a = i * (NT + 1), b = a + NT;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

/* ---------- the wing deformation (GLSL, mirrored in JS for the tail root) ---------- */
const DEFORM_GLSL = /* glsl */`
uniform float uPhase, uFlap, uLift, uDroop, uAsym, uRipple, uTime, uHalf;
float wingW(float a) { float t = clamp((a - 0.17) / 0.83, 0.0, 1.0); return t * t * (1.6 - 0.6 * t); }
float wingY(vec2 xz) {
  float a = min(abs(xz.y) / uHalf, 1.0);
  float w = wingW(a);
  // travelling wave: the tip lags the root, the trailing edge lags the leading edge
  float ph = uPhase - 1.5 * a + 2.2 * (xz.x - 0.05);
  float y = w * (uFlap * sin(ph) + uLift) - uDroop * w * (0.6 + 0.4 * a);
  y += uAsym * sign(xz.y) * w;
  return y;
}
vec3 mantaDeform(vec3 p, vec2 sp, inout vec3 n) {
  float e = 0.012;
  float y0 = wingY(p.xz);
  float fx = (wingY(p.xz + vec2(e, 0.0)) - wingY(p.xz - vec2(e, 0.0))) / (2.0 * e);
  float fz = (wingY(p.xz + vec2(0.0, e)) - wingY(p.xz - vec2(0.0, e))) / (2.0 * e);
  // ripples along the soft crepe edge (strongest at the rim, none at the head)
  float edge = (1.0 - smoothstep(0.0, 0.5, abs(sin(sp.y)))) + smoothstep(0.75, 1.0, abs(sp.x));
  float a = abs(sp.x);
  float rw = smoothstep(0.2, 0.45, a) * clamp(edge, 0.0, 1.0);
  float rp = 26.0 * sp.x + 6.0 * cos(sp.y) - uTime * 2.2;
  float rip = (0.004 + uRipple) * rw * sin(rp);
  vec3 q = p;
  q.y += y0 + rip;
  // keep the wing length: a raised tip comes in a little
  q.z -= sign(p.z) * 0.45 * y0 * y0 / max(abs(p.z), 0.12);
  n = normalize(n - n.y * vec3(fx, 0.0, fz));
  return q;
}
`;

const FRAG_HEAD = /* glsl */`
uniform float uBlush, uSmile, uMouthO, uKnee, uSat, uSparkle, uTime, uGlow;
varying vec3 vRest;
varying vec2 vSP;
${CREPE_GLSL}
`;

const FRAG_PAINT = /* glsl */`
  float faceMask = 0.0, sauce = 0.0;
  {
    float top = smoothstep(-0.12, 0.12, sin(vSP.y));
    float a = abs(vSP.x);
    vec2 p = vRest.xz;
    vec3 col = crepeColor(p, top);
    // the middle of the body a touch more golden, the thin rim paler
    float rim = 1.0 - smoothstep(0.0, 0.45, abs(sin(vSP.y)));
    col = mix(col, col * vec3(1.02, 0.95, 0.86), (1.0 - smoothstep(0.1, 0.45, a)) * top * 0.5);
    col = mix(col, vec3(1.0, 0.93, 0.78), rim * 0.2);
    // powdered sugar: a soft dusting over the back, densest in the middle
    // (a sieve's worth: soft drifts in the middle of the back, fading out in patches)
    float drift = smoothstep(0.45, 0.75, crepeFbm(p * 7.0 + 2.3));
    float dustA = top * (1.0 - smoothstep(0.05, 0.42, length(vec2(p.x + 0.02, p.y * 1.1)))) * smoothstep(0.35, 0.8, sin(vSP.y)) * (0.35 + 0.65 * drift);
    float grain = crepeHash(floor(p * 230.0));
    float dust = dustA * (step(0.78, grain) * 0.8 + 0.45 * smoothstep(0.4, 0.8, crepeFbm(p * 45.0)));
    col = mix(col, vec3(1.0, 0.99, 0.97), clamp(dust, 0.0, 0.8));
    // strawberry sauce: a zigzag drizzle across the back
    float zz = -0.075 + 0.055 * sin(p.y * 15.0 + 0.6) - 0.16 * pow(abs(p.y) / uHalf, 1.6);
    float slope = 0.055 * 15.0 * cos(p.y * 15.0 + 0.6);
    float dd = abs(p.x - zz) / sqrt(1.0 + slope * slope);
    float span = 1.0 - smoothstep(0.38, 0.47, abs(p.y));
    float wdt = 0.019 * (0.75 + 0.25 * sin(p.y * 7.0 + 1.3)) * span;
    float aad = fwidth(dd) + 1e-4;
    sauce = (1.0 - smoothstep(wdt - aad, wdt + aad, dd)) * step(0.0, sin(vSP.y)) * smoothstep(0.2, 0.5, sin(vSP.y));
    vec3 sauceCol = mix(vec3(0.66, 0.04, 0.2), vec3(0.92, 0.22, 0.4), smoothstep(wdt, 0.0, dd) * 0.6);
    col = mix(col, sauceCol, sauce);

    /* face, painted on the blunt front of the head */
    float th = vSP.y, s = vSP.x;
    // blush: two soft ovals out from the mouth corners
    for (int i = 0; i < 2; i++) {
      float sc = i == 0 ? -0.235 : 0.235;
      float bl = 1.0 - smoothstep(0.1, 1.0, length(vec2((s - sc) / 0.075, (th - 0.5) / 0.32)));
      col = mix(col, vec3(1.0, 0.42, 0.52), bl * uBlush * 0.95);
    }
    // the smile: a soft curve across the front, corners up; opens into a little rounded "o"
    float sw = 0.105;
    if (abs(s) < sw * 1.3 && th < 1.4) {
      float t = s / sw, t2 = t * t;
      float yLine = 0.3 + 0.16 * t2 * uSmile;               // θ of the lip line (bigger θ = higher on the face)
      float oR = uMouthO * (1.0 - smoothstep(0.35, 1.0, abs(t)));
      float aam = fwidth(th) * 1.2 + 1e-4;
      float lw = 0.06 * (1.0 - 0.45 * t2);
      float lip = (1.0 - smoothstep(lw - aam, lw + aam, abs(th - yLine))) * (1.0 - smoothstep(0.92, 1.08, abs(t)));
      float inside = smoothstep(yLine - 0.15 * oR - aam, yLine - 0.15 * oR + aam, th) * (1.0 - smoothstep(yLine - aam, yLine + aam, th)) * step(0.01, oR) * step(abs(t), 0.85);
      inside = max(inside, (1.0 - smoothstep(0.0, aam * 2.0, length(vec2(t * 0.11, th - yLine + 0.07 * oR)) - 0.075 * oR)) * step(0.02, uMouthO));
      vec3 ink = vec3(0.3, 0.07, 0.1);
      vec3 mouthCol = mix(vec3(0.5, 0.15, 0.22), vec3(1.0, 0.5, 0.6), smoothstep(0.0, 0.08, yLine - th) * 0.6);
      col = mix(col, mouthCol, inside);
      col = mix(col, ink, lip * (1.0 - inside));
      faceMask = max(faceMask, max(lip, inside));
    }
    diffuseColor.rgb = col;
  }
`;

const FRAG_GLOW = /* glsl */`
  #include <emissivemap_fragment>
  {
    vec3 V = normalize(vViewPosition);
    float fr = pow(1.0 - clamp(abs(dot(normal, V)), 0.0, 1.0), 2.0);
    float thin = 1.0 - smoothstep(0.1, 0.5, abs(sin(vSP.y)));
    float notFace = 1.0 - clamp(faceMask, 0.0, 1.0);
    // a soft warm glow of its own colour (the crepe is thin: light comes through at the rim)
    totalEmissiveRadiance = diffuseColor.rgb * (uGlow + 0.1 * thin) * notFace + vec3(1.0, 0.8, 0.55) * fr * 0.08 * notFace;
    // the sauce has a wet glint
    totalEmissiveRadiance += vec3(1.0, 0.85, 0.9) * sauce * pow(fr, 1.5) * 0.3;
    // powdered sugar sparkles
    vec2 cp = vRest.xz * 70.0;
    vec2 cell = floor(cp);
    float hh = crepeHash(cell);
    float d = length(fract(cp) - 0.5);
    float tw = pow(0.5 + 0.5 * sin(uTime * (1.0 + 2.0 * hh) + hh * 40.0), 10.0);
    float topk = smoothstep(0.3, 0.8, sin(vSP.y)) * (1.0 - smoothstep(0.2, 0.7, length(vRest.xz)));
    totalEmissiveRadiance += vec3(1.0, 0.98, 0.94) * step(0.86, hh) * (1.0 - smoothstep(0.05, 0.2, d)) * tw * topk * uSparkle;
  }
`;

export function makeBodyMaterial() {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.62, metalness: 0, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffe2b0'),
    clearcoat: 0.12, clearcoatRoughness: 0.5, envMapIntensity: 0.55, side: THREE.FrontSide,
  });
  const U = {
    uPhase: { value: 0 }, uFlap: { value: 0 }, uLift: { value: 0 }, uDroop: { value: 0 }, uAsym: { value: 0 },
    uRipple: { value: 0 }, uTime: { value: 0 }, uHalf: { value: HALF },
    uBlush: { value: 0.5 }, uSmile: { value: 1 }, uMouthO: { value: 0 }, uSparkle: { value: 1 }, uGlow: { value: 0.06 },
    uKnee: { value: 0.5 }, uSat: { value: 1.35 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute vec2 aSP;\nvarying vec3 vRest;\nvarying vec2 vSP;\n' + DEFORM_GLSL + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal;\nvec3 mantaPos = mantaDeform(position, aSP, objectNormal);\nvRest = position; vSP = aSP;')
      .replace('#include <begin_vertex>', 'vec3 transformed = mantaPos;');
    sh.fragmentShader = FRAG_HEAD + 'uniform float uHalf;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_PAINT)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.22, sauce);')
      .replace('#include <emissivemap_fragment>', FRAG_GLOW)
      .replace('#include <opaque_fragment>', TONE_GLSL + '#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'crepe-manta-1';
  return { material: m, U };
}

/* JS mirror of wingY (for the tail root and anything riding the wing) */
export function wingY(x, z, U) {
  const a = Math.min(Math.abs(z) / HALF, 1);
  const t = Math.min(1, Math.max(0, (a - 0.17) / 0.83)), w = t * t * (1.6 - 0.6 * t);
  const ph = U.uPhase.value - 1.5 * a + 2.2 * (x - 0.05);
  return w * (U.uFlap.value * Math.sin(ph) + U.uLift.value) - U.uDroop.value * w * (0.6 + 0.4 * a) + U.uAsym.value * Math.sign(z) * w;
}

/* ---------- cephalic fins: two little crepe rolls ---------- */
// A cephalic fin rolled up like a crepe: a soft tapered horn that leaves the head forward and curls
// down and under, thick at the root (it melts into the head), slim and rounded at the tip, where the
// rolled layers show as a spiral. Built along a curved spine in model units (the root at the origin,
// heading +X, curling toward −Y); aRoll = (t along the spine 0..1, r across 0..1, angle round it).
export const ROLL = { len: 0.16, r0: 0.042, r1: 0.017, curl: 3.9 };
function rollGeometry() {
  const NL = 30, NA = 24, NC = 6; // along, around, tip-cap rings
  const spine = [], tang = [];
  {
    let x = 0, y = 0;
    for (let i = 0; i <= NL; i++) {
      const t = i / NL, phi = ROLL.curl * Math.pow(t, 2.1); // straight at the root, curling tighter toward the tip
      spine.push([x, y]); tang.push([Math.cos(phi), -Math.sin(phi)]);
      const dl = ROLL.len / NL;
      x += Math.cos(phi) * dl; y -= Math.sin(phi) * dl;
    }
  }
  const radius = (t) => {
    const taper = ROLL.r0 + (ROLL.r1 - ROLL.r0) * Math.pow(t, 0.9);
    return taper * (1 + 0.22 * (1 - smooth(0, 0.22, t))); // a soft flare where it joins the head
  };
  const pos = [], roll = [], idx = [];
  const ring = (cx, cy, tx, ty, r, t, rn) => {
    // cross-section frame: n = in the curl plane (perpendicular to the spine), z across
    const nx = -ty, ny = tx;
    for (let j = 0; j <= NA; j++) {
      const a = (j / NA) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const rr = r * (1 - 0.1 * ca * ca); // a touch flattened in the curl plane (a pressed roll)
      pos.push(cx + nx * ca * rr, cy + ny * ca * rr, sa * r * 1.04);
      roll.push(t, rn, a);
    }
  };
  for (let i = 0; i <= NL; i++) {
    const t = i / NL;
    ring(spine[i][0], spine[i][1], tang[i][0], tang[i][1], radius(t), t, 1);
  }
  // rounded tip cap (a little dome over the spiral end)
  const [ex, ey] = spine[NL], [tx, ty] = tang[NL], rt = radius(1);
  for (let k = 1; k <= NC; k++) {
    const u = k / NC, ang = u * Math.PI / 2;
    const r = rt * Math.cos(ang) + 1e-4, d = rt * 0.75 * Math.sin(ang);
    ring(ex + tx * d, ey + ty * d, tx, ty, r, 1, Math.cos(ang));
  }
  // root cap (inside the head, never seen): a short dome backwards
  const root0 = pos.length / 3;
  {
    const [rx, ry] = spine[0], [qx, qy] = tang[0], r0 = radius(0);
    for (let k = 1; k <= 3; k++) {
      const ang = (k / 3) * Math.PI / 2;
      ring(rx - qx * r0 * 0.6 * Math.sin(ang), ry - qy * r0 * 0.6 * Math.sin(ang), qx, qy, r0 * Math.cos(ang) + 1e-4, 0, 1);
    }
  }
  const W = NA + 1, rings = NL + 1 + NC;
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < NA; j++) {
    const a = i * W + j, b = a + W;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  // root cap strips: ring 0 → root rings (reverse winding)
  for (let k = 0; k < 3; k++) {
    const A = k === 0 ? 0 : root0 + (k - 1) * W, B = root0 + k * W;
    for (let j = 0; j < NA; j++) idx.push(A + j, A + j + 1, B + j, A + j + 1, B + j + 1, B + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aRoll', new THREE.Float32BufferAttribute(roll, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function makeRolls(U) {
  const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.6, sheen: 0.3, sheenColor: new THREE.Color('#ffe2b0'), sheenRoughness: 0.6, envMapIntensity: 0.55 });
  const RU = { uKnee: U.uKnee, uSat: U.uSat };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, RU);
    sh.vertexShader = 'attribute vec3 aRoll;\nvarying vec3 vRoll;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoll = aRoll;');
    sh.fragmentShader = 'uniform float uKnee, uSat;\nvarying vec3 vRoll;\n' + CREPE_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float t = vRoll.x, rn = vRoll.y, ang = vRoll.z;
          vec3 col = crepeColor(vec2(t * 0.12, ang * 0.03) + 0.37, 1.0);
          // the outer edge of the rolled crepe winds once round the horn: a soft golden fold line
          float wnd = fract(ang / 6.2832 - t * 0.9);
          float fold = 1.0 - smoothstep(0.0, 0.06, min(wnd, 1.0 - wnd));
          col = mix(col, col * vec3(0.78, 0.58, 0.4), fold * 0.7 * (1.0 - smoothstep(0.85, 1.0, t)));
          // the tip: the rolled layers as a spiral, pale batter between golden lines
          float cap = step(0.999, t) * (1.0 - smoothstep(0.9, 0.99, rn));
          float r = rn;
          float sp = fract(r * 2.2 - ang / 6.2832);
          float line = 1.0 - smoothstep(0.08, 0.2, min(sp, 1.0 - sp));
          vec3 capCol = mix(vec3(0.97, 0.82, 0.55), vec3(0.62, 0.3, 0.09), line * smoothstep(0.08, 0.2, r));
          col = mix(col, capCol, cap);
          diffuseColor.rgb = col;
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = diffuseColor.rgb * 0.14;')
      .replace('#include <opaque_fragment>', TONE_GLSL + '#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'crepe-roll-2';
  const mesh = new THREE.InstancedMesh(rollGeometry(), mat, 2);
  mesh.frustumCulled = false;
  return mesh;
}

/* ---------- tail: a ribbon of strawberry sauce ---------- */
// a flat tapering strip along −X from the back of the body, waving in a vertex shader
export const TAIL_LEN = 0.56;
export function makeTail(U) {
  const N = 40;
  const pos = [], uvs = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const w = 0.026 * (1 - t) ** 0.8 + 0.004;
    for (const side of [-1, 1]) {
      pos.push(-t * TAIL_LEN, 0, side * w);
      uvs.push(t, side * 0.5 + 0.5);
    }
    if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const TU = { uTailPh: { value: 0 }, uTailAmp: { value: 0.03 }, uTailSway: { value: 0 }, uTailDroop: { value: 0 }, uKnee: U.uKnee, uSat: U.uSat };
  const mat = new THREE.MeshPhysicalMaterial({ color: '#e23a68', roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.2, envMapIntensity: 0.5, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, TU);
    sh.vertexShader = 'uniform float uTailPh, uTailAmp, uTailSway, uTailDroop;\nvarying vec2 vUv2;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vUv2 = uv;
        {
          float t = uv.x;
          // a slow wave running down the ribbon, a lazy sideways sway and a little twist
          float wv = sin(uTailPh - t * 7.0) * uTailAmp * t;
          float sway = uTailSway * t * t;
          transformed.y += wv - uTailDroop * t * t - 0.3 * t * t;
          transformed.z += sway;
          float tw = sin(uTailPh * 0.7 - t * 4.0) * 0.5 * t;
          transformed.y += transformed.z * tw;
        }`);
    sh.fragmentShader = 'uniform float uKnee, uSat;\nvarying vec2 vUv2;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.62, 0.74), (1.0 - abs(vUv2.y - 0.5) * 2.0) * 0.35);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = diffuseColor.rgb * 0.22;')
      .replace('#include <opaque_fragment>', TONE_GLSL + '#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'crepe-tail-1';
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  return { mesh, U: TU };
}

export function makeBody() {
  const geo = buildBody();
  const { material, U } = makeBodyMaterial();
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false; // the shader flaps the wings well outside the rest bounds
  return { mesh, U };
}
