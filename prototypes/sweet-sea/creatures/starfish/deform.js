// deform.js: how the starfish's five arms bend. One set of numbers drives both the vertex shader
// (the whole cookie bends smoothly, see bodyMaterial in materials.js) and the CPU copy below (the
// brain needs to know where the arm tips are: feet on the taskbar, the sugar it hugs, the wave).
//
// Body frame: the star lies in the XY plane, face toward +Z, centre at the origin. Arm k points at
// 90° + 72°k (0 up, 1 upper left, 2 lower left, 3 lower right, 4 upper right).
// Each arm bends from R0 out to its tip along a circular arc:
//   curl     total out-of-plane angle at the tip (+ curls the tip toward the viewer)
//   bend     total in-plane angle at the tip (+ swings the tip counter-clockwise)
//   stretch  length scale of the bending part (reach, tiptoe)
// A vertex belongs to the arms by its angle around the centre (soft gaussian weights), so the
// webbing between two arms follows both; the core (r < R0) never moves, which keeps the face still.
// A travelling ripple (tube feet) swells the arms' edges a little.
import * as THREE from 'three';

export const R0 = 0.12;            // where the arms start to bend
export const TIP = 0.318;          // the centre of the plump arm tip ball
export const TIP_R = 0.074;        // its radius
export const SPAN = TIP - R0;      // bending length to the tip centre
export const ARM_ANG = [0, 1, 2, 3, 4].map((k) => (90 + 72 * k) * Math.PI / 180);
const W_SIG = 0.42;

export function makeArms() {
  return Array.from({ length: 5 }, () => ({ curl: 0, bend: 0, stretch: 1 }));
}

/* ---------- GLSL ---------- */
export const DEFORM_GLSL = /* glsl */`
uniform float uCurl[5];
uniform float uBend[5];
uniform float uStretch[5];
uniform vec3 uRipple; // amplitude, phase, wavenumber
vec2 arcMap(float u, float h, float total, float len) {
  // a strip point (u along, h across) bent along an arc whose angle grows to 'total' at 'len'
  float k = total / len;
  if (abs(k) < 1e-4) return vec2(u, h + 0.5 * k * u * u);
  float a = k * u;
  return vec2(sin(a) / k - h * sin(a), (1.0 - cos(a)) / k + h * cos(a));
}
vec3 starDeform(vec3 p) {
  float r = length(p.xy);
  if (r < ${R0.toFixed(3)} * 0.98) return p;
  float th = atan(p.y, p.x);
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int k = 0; k < 5; k++) {
    float ak = 1.5707963 + 1.2566371 * float(k);
    float dth = mod(th - ak + 3.1415927, 6.2831853) - 3.1415927;
    float w = exp(-(dth * dth) / ${(W_SIG * W_SIG).toFixed(4)});
    vec2 d = vec2(cos(ak), sin(ak)), n = vec2(-d.y, d.x);
    float s = dot(p.xy, d) - ${R0.toFixed(3)};
    vec3 q = p;
    if (s > 0.0) {
      float g = uStretch[k];
      float u = s * g;
      float l = dot(p.xy, n);
      l *= 1.0 + uRipple.x * sin(u * uRipple.z - uRipple.y) * smoothstep(0.0, 0.07, u);
      vec2 cz = arcMap(u, p.z, uCurl[k], ${SPAN.toFixed(3)} * g);
      vec2 bl = arcMap(cz.x, l, uBend[k], ${SPAN.toFixed(3)} * g);
      q = vec3(d * (${R0.toFixed(3)} + bl.x) + n * bl.y, cz.y);
    }
    acc += q * w; ws += w;
  }
  return acc / ws;
}`;

/* ---------- CPU copy ---------- */
function arcMap(u, h, total, len, out) {
  const k = total / len;
  if (Math.abs(k) < 1e-4) { out[0] = u; out[1] = h + 0.5 * k * u * u; return out; }
  const a = k * u;
  out[0] = Math.sin(a) / k - h * Math.sin(a); out[1] = (1 - Math.cos(a)) / k + h * Math.cos(a);
  return out;
}
const A = [0, 0], Bv = [0, 0];
/** the deformed position of a point on arm k's centre line (body frame), ignoring the ripple */
export function armPoint(arms, k, along, z = 0, out = new THREE.Vector3()) {
  const a = ARM_ANG[k], dx = Math.cos(a), dy = Math.sin(a);
  const s = along - R0;
  if (s <= 0) return out.set(dx * along, dy * along, z);
  const g = arms[k].stretch, u = s * g;
  arcMap(u, z, arms[k].curl, SPAN * g, A);
  arcMap(A[0], 0, arms[k].bend, SPAN * g, Bv);
  return out.set(dx * (R0 + Bv[0]) - dy * Bv[1], dy * (R0 + Bv[0]) + dx * Bv[1], A[1]);
}
/** the centre of arm k's tip ball (body frame) */
export const tipPoint = (arms, k, out) => armPoint(arms, k, TIP, 0, out);

/**
 * In-plane IK for one arm (no curl): the bend and stretch that put the tip centre at body-frame
 * point (x, y). Returns false if it had to clamp.
 */
export function solveArm(arm, k, x, y, lim = { bend: 1.25, sMin: 0.72, sMax: 1.32 }) {
  const a = ARM_ANG[k];
  const vx = x - Math.cos(a) * R0, vy = y - Math.sin(a) * R0;
  let half = Math.atan2(vy, vx) - a;
  half = Math.atan2(Math.sin(half), Math.cos(half));
  let bend = 2 * half;
  const sinc = Math.abs(half) < 1e-4 ? 1 : Math.sin(half) / half;
  let stretch = Math.hypot(vx, vy) / (SPAN * sinc);
  const b0 = bend, s0 = stretch;
  bend = THREE.MathUtils.clamp(bend, -lim.bend, lim.bend);
  stretch = THREE.MathUtils.clamp(stretch, lim.sMin, lim.sMax);
  arm.bend = bend; arm.stretch = stretch; arm.curl = arm.curl ?? 0;
  return b0 === bend && s0 === stretch;
}
