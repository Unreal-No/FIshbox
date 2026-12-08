// material.js: the blueberry-cheesecake whale's surface, its body deformation and its painted face.
// Body mesh frame (specs/body.json): forward +X (snout x≈0.68, tail stock x≈-0.7), up +Y, left flank
// +Z. Zones: 0 body (blueberry back), 1 belly (cheesecake), 2 eye, 3 flipper on +Z, 4 flipper on −Z,
// 5 fluke. The flippers and the fluke are procedural (fins.js) and share this material.
//
// Deformation (vertex shader, in the rest frame, normals rotated with it; deform() is its JS twin for
// points on the body, so the berries, the blowhole and the mouth ride it exactly):
//   0. flippers: each pectoral flipper turns about its shoulder (raise = a wave / a flap, sweep = tuck
//      back for a glide), softly more toward the tip so the long flipper bends like a soft toy;
//   1. breath + throat: the trunk swells a touch (sleepy breathing); the throat pleats balloon out
//      for the big gulp (uThroat);
//   2. head turn: the front of the body yaws/pitches about a pivot behind the eyes;
//   3. fluke stroke: a slow VERTICAL wave from the chest to the fluke, growing toward the tail;
//   4. bend: one circular bend of the whole body about the mid body (curl into turns, droop at home).
// Paint (fragment shader, in the rest frame): big glossy eyes with lids, blush, a wide whale smile that
// opens for the gulp, the cream throat pleats, a graham-cracker crust band under the belly, and a
// faint blueberry-swirl marbling on the back.
import * as THREE from 'three';

export const FACE = {
  eyeC: new THREE.Vector3(0.33, 0.05, 0.12),            // the eye is painted radially from here...
  eyeN: new THREE.Vector3(0.6, 0.2, 0.78).normalize(),  // ...centred on this direction
  eyeR: new THREE.Vector2(0.36, 0.43),                   // eye ellipse, in sines of the angle from eyeN
  cheek: new THREE.Vector3(0.47, -0.035, 0.32), cheekR: new THREE.Vector3(0.075, 0.045, 0.075),
  mouth: new THREE.Vector4(0.27, -0.1, 0.9, 0.05),      // axis x, centre height at the front, half angle, corner lift
  mouthTip: new THREE.Vector3(0.66, -0.08, 0),            // the sugar is swallowed here
  blowhole: new THREE.Vector3(0.1, 0.36, 0),              // the spout comes out here
  crown: new THREE.Vector3(0.3, 0.385, 0),                // the blueberry topping sits here
  hingeL: new THREE.Vector3(0.14, -0.15, 0.28),           // flipper shoulders (mirrored)
};

export const XM = -0.05; // the mid body: the bend pivots here
const HEADX = 0.08;      // the head turns about this x

const VERT_HEAD = /* glsl */`
uniform float uWaveAmp, uWavePhase, uWaveK, uBreath, uThroat, uMouth;
uniform vec2 uBend, uHead, uFlipL, uFlipR;
attribute float _zone;
varying vec3 vRest, vRestN;
varying float vZone;
vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
float waveAt(float x) {
  float u = clamp((0.3 - x) / 1.12, 0.0, 1.0);
  return uWaveAmp * (0.05 + 0.95 * u * u) * sin(uWavePhase - uWaveK * u);
}
vec3 whaleDeform(vec3 p, inout vec3 n, float zone) {
  // 0. flippers about their shoulders
  if (zone > 2.5 && zone < 4.5) {
    float side = zone < 3.5 ? 1.0 : -1.0;
    vec2 f = zone < 3.5 ? uFlipL : uFlipR;
    vec3 h = vec3(${FACE.hingeL.x.toFixed(3)}, ${FACE.hingeL.y.toFixed(3)}, ${FACE.hingeL.z.toFixed(3)} * side);
    vec3 r = p - h;
    float w = 0.55 + 0.45 * smoothstep(0.0, 0.42, length(r));
    float a = -side * f.x * w;         // raise: about the body's long axis
    r.yz = rot2(r.yz, a); n.yz = rot2(n.yz, a);
    float b = side * f.y * w;          // sweep: about the vertical
    r.xz = rot2(r.xz, b); n.xz = rot2(n.xz, b);
    p = h + r;
  }
  float x0 = p.x;
  // 1. breath and the throat
  float bw = uBreath * (1.0 - smoothstep(0.1, 0.55, abs(x0 + 0.02)));
  vec3 q = vec3(p.x, (p.y + 0.02) * (1.0 + bw) - 0.02, p.z * (1.0 + 0.8 * bw));
  float tw = uThroat * smoothstep(-0.25, 0.1, x0) * (1.0 - smoothstep(0.42, 0.66, x0)) * smoothstep(0.02, -0.22, p.y);
  q.y -= 0.075 * tw; q.z *= 1.0 + 0.16 * tw;
  q.y -= 0.025 * uMouth * smoothstep(0.38, 0.62, x0) * smoothstep(-0.04, -0.2, p.y);
  // 2. head turn
  float hw = smoothstep(-0.15, 0.3, x0);
  q.x -= ${HEADX.toFixed(3)};
  float ay = uHead.x * hw, ap = uHead.y * hw;
  q.xz = rot2(q.xz, ay); n.xz = rot2(n.xz, ay);
  q.xy = rot2(q.xy, ap); n.xy = rot2(n.xy, ap);
  q.x += ${HEADX.toFixed(3)};
  // 3. fluke stroke (vertical)
  float wy = waveAt(x0);
  float slope = (waveAt(x0 + 0.01) - waveAt(x0 - 0.01)) / 0.02;
  q.y += wy;
  n.xy = rot2(n.xy, atan(slope));
  // 4. bend about the mid body
  float k = length(uBend);
  if (k > 1e-4) {
    vec2 d = uBend / k;
    float R = 1.0 / k, xm = ${XM.toFixed(3)};
    float w = q.z * d.x + q.y * d.y;
    float phi = k * (q.x - xm), rr = R - w;
    float w2 = R - rr * cos(phi);
    q.x = xm + rr * sin(phi);
    q.z += d.x * (w2 - w); q.y += d.y * (w2 - w);
    float nw = n.z * d.x + n.y * d.y;
    vec2 nn = rot2(vec2(n.x, nw), phi);
    n.x = nn.x; n.z += d.x * (nn.y - nw); n.y += d.y * (nn.y - nw);
  }
  return q;
}
`;

/* the JS twin of whaleDeform for points on the body (no flippers) */
const rot2 = (a, b, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return [a * c - b * s, a * s + b * c]; };
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/** @param {THREE.Vector3} p rest-frame point (not modified) @param {object} U uniforms @param {THREE.Vector3} out */
export function deform(p, U, out) {
  const x0 = p.x;
  const waveAt = (x) => { const u = Math.min(1, Math.max(0, (0.3 - x) / 1.12)); return U.uWaveAmp.value * (0.05 + 0.95 * u * u) * Math.sin(U.uWavePhase.value - U.uWaveK.value * u); };
  const bw = U.uBreath.value * (1 - sstep(0.1, 0.55, Math.abs(x0 + 0.02)));
  let qx = p.x, qy = (p.y + 0.02) * (1 + bw) - 0.02, qz = p.z * (1 + 0.8 * bw);
  const tw = U.uThroat.value * sstep(-0.25, 0.1, x0) * (1 - sstep(0.42, 0.66, x0)) * sstep(0.02, -0.22, p.y);
  qy -= 0.075 * tw; qz *= 1 + 0.16 * tw;
  qy -= 0.025 * U.uMouth.value * sstep(0.38, 0.62, x0) * sstep(-0.04, -0.2, p.y);
  const hw = sstep(-0.15, 0.3, x0);
  qx -= HEADX;
  [qx, qz] = rot2(qx, qz, U.uHead.value.x * hw);
  [qx, qy] = rot2(qx, qy, U.uHead.value.y * hw);
  qx += HEADX;
  qy += waveAt(x0);
  const bz = U.uBend.value.x, by = U.uBend.value.y, k = Math.hypot(bz, by);
  if (k > 1e-4) {
    const dx = bz / k, dy = by / k, R = 1 / k;
    const w = qz * dx + qy * dy, phi = k * (qx - XM), r = R - w, w2 = R - r * Math.cos(phi);
    qx = XM + r * Math.sin(phi); qz += dx * (w2 - w); qy += dy * (w2 - w);
  }
  return out.set(qx, qy, qz);
}

const FRAG_HEAD = /* glsl */`
uniform float uTime, uLid, uLow, uBlush, uMouth, uHappy, uGlow, uRim, uKnee, uSat, uThroat, uSing;
uniform vec2 uLine;
uniform vec3 uEyeC, uEyeN, uEyeU, uEyeV, uCheek, uCheekR, uRimColor;
uniform vec2 uEyeR;
uniform vec4 uMouthP; // axis x, centre height, half angle, corner lift
varying vec3 vRest, vRestN;
varying float vZone;
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

const FRAG_FACE = /* glsl */`
  float faceMask = 0.0, glint = 0.0, eyeDark = 0.0;
  if (vZone > 4.5) {
    /* the fluke: blueberry on top, a pale lilac cream underneath, split along the rim by the rest normal
       (the blade is seen mostly edge-on, so the split has to be crisp to read) */
    float up = smoothstep(-0.18, 0.22, vRestN.y);
    vec3 under = vec3(0.95, 0.91, 0.98);
    vec3 top = mix(vec3(0.5, 0.39, 0.86), vec3(0.42, 0.31, 0.8), smoothstep(-0.7, -1.05, vRest.x));
    diffuseColor.rgb = mix(under, top, up);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.98, 0.95, 1.0), 0.35 * (1.0 - smoothstep(0.0, 0.12, abs(vRestN.y))) * (1.0 - up));
  }
  if (vZone < 2.5) {
    vec3 pr = vec3(vRest.x, vRest.y, abs(vRest.z));
    /* blueberry swirl: soft violet ribbons marbled through the back, like a swirled cheesecake top */
    {
      vec3 sp = vRest * vec3(4.2, 5.0, 5.0);
      float wv = vnoise(sp + 3.1) * 2.0 + vnoise(sp * 2.1 + 7.0) * 0.7;
      float rib = sin(vRest.x * 9.0 + vRest.z * 6.0 + wv * 3.4);
      float back = smoothstep(-0.02, 0.16, vRest.y) * step(vZone, 0.5) * (1.0 - smoothstep(0.24, 0.42, vRest.x));
      float deep = smoothstep(0.3, 0.9, rib) * back;
      float light = smoothstep(0.5, 0.95, -rib) * back;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.31, 0.78), 0.16 * deep);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.75, 0.97), 0.1 * light);
    }
    /* throat pleats: soft cream folds running from the chin back along the belly */
    {
      float a = atan(vRest.z, -(vRest.y + 0.02));
      float region = smoothstep(-0.12, 0.08, vRest.x) * (1.0 - smoothstep(0.48, 0.6, vRest.x)) * (1.0 - smoothstep(0.75, 1.05, abs(a)));
      region *= smoothstep(-0.06, -0.16, vRest.y);
      float fold = 0.5 + 0.5 * cos(a * 15.0 * (1.0 - 0.18 * uThroat));
      float groove = smoothstep(0.72, 1.0, fold);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.8, 0.67), 0.45 * groove * region);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.99, 0.95), 0.4 * smoothstep(0.3, 0.0, fold) * region);
    }
    /* graham-cracker crust: a golden crumb band where the belly faces down */
    {
      float down = smoothstep(-0.8, -0.93, vRestN.y) * smoothstep(0.5, 0.3, vRest.x) * smoothstep(-0.5, -0.3, vRest.x);
      float crumb = vnoise(vRest * 38.0);
      vec3 crust = mix(vec3(0.93, 0.72, 0.47), vec3(0.98, 0.83, 0.6), smoothstep(0.3, 0.7, crumb));
      diffuseColor.rgb = mix(diffuseColor.rgb, crust, down);
    }
    /* blush */
    float bl = (1.0 - smoothstep(0.2, 1.1, length((pr - uCheek) / uCheekR))) * uBlush;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.52, 0.68), 0.8 * bl);
    /* eyes */
    vec3 dq = normalize(pr - uEyeC);
    vec2 e = vec2(dot(dq, uEyeU), dot(dq, uEyeV)) / uEyeR;
    float rho = length(e);
    float front = smoothstep(0.0, 0.25, dot(dq, uEyeN));
    float aa = fwidth(rho) + 1e-4, aay = fwidth(e.y) * 1.2 + 1e-4;
    float inEye = (1.0 - smoothstep(1.0 - aa, 1.0 + aa, rho)) * front;
    float x2 = e.x * e.x;
    float yU = mix(1.25, uLine.x, uLid) + mix(-0.45, uLine.y, smoothstep(0.35, 1.0, uLid)) * x2;
    float yL = mix(-1.6, uLine.x, uLow) + mix(0.1, uLine.y, uLow) * x2;
    float open = (1.0 - smoothstep(yU - aay, yU + aay, e.y)) * smoothstep(yL - aay, yL + aay, e.y);
    float eyeVis = inEye * open;
    vec3 ink = vec3(0.045, 0.03, 0.11);
    /* a glossy blueberry-candy eye: near-black plum at the top, a soft violet glow welling up from the
       bottom, a darker limbus ring so it reads as a rounded eyeball, not a hole */
    float low = smoothstep(-0.15, -0.95, e.y);
    vec3 eyeCol = mix(ink, vec3(0.34, 0.2, 0.7), low * 0.85);
    eyeCol = mix(eyeCol, vec3(0.62, 0.48, 0.95), smoothstep(-0.6, -0.98, e.y) * (1.0 - smoothstep(0.55, 0.95, abs(e.x))) * 0.45);
    eyeCol *= 1.0 - 0.45 * smoothstep(0.78, 1.0, rho);
    float h1 = 1.0 - smoothstep(0.2, 0.235, length((e - vec2(0.26, 0.36)) * vec2(1.0, 0.85)));
    float h2 = 1.0 - smoothstep(0.075, 0.1, length(e - vec2(-0.3, -0.42)));
    float h3 = 1.0 - smoothstep(0.035, 0.055, length(e - vec2(0.5, 0.12)));
    float hl = max(max(h1, 0.85 * h2), 0.75 * h3);
    eyeCol = mix(eyeCol, vec3(1.0), hl);
    diffuseColor.rgb = mix(diffuseColor.rgb, eyeCol, eyeVis);
    glint = hl * eyeVis;
    eyeDark = eyeVis * (1.0 - hl);
    float lw = 0.1 * (1.0 - 0.45 * x2) + 0.035 * uHappy;
    float line = (1.0 - smoothstep(lw - aay, lw + aay, abs(e.y - yU))) * smoothstep(0.04, 0.2, uLid) * (1.0 - smoothstep(0.92, 1.08, rho)) * front;
    diffuseColor.rgb = mix(diffuseColor.rgb, ink * 1.25 + vec3(0.05, 0.02, 0.06), line);
    faceMask = max(eyeVis, line); // the closed lid is skin: it keeps the body's tone and glow
    /* the smile: a long gentle whale smile around the snout, its corners curling up under the eyes */
    {
      float ph = atan(vRest.z, vRest.x - uMouthP.x);
      float t = ph / uMouthP.z, t2 = t * t;
      float y = vRest.y - (uMouthP.y + uMouthP.w * t2 * t2 + 0.012 * t2);
      float side = step(0.0, vRest.x - uMouthP.x);
      float sing = uSing * (1.0 - smoothstep(0.0, 0.35, abs(t)));
      float open = max(uMouth * 0.12 * max(0.0, 1.0 - t2 * t2), sing * 0.035);
      float aam = fwidth(y) * 1.2 + 1e-4;
      float inside = step(t2, 1.0) * side * smoothstep(-open - aam, -open + aam, y) * (1.0 - smoothstep(-aam, aam, y)) * step(0.001, open);
      float lineW = 0.006 * (1.0 - 0.5 * t2);
      float smile = (1.0 - smoothstep(lineW - aam, lineW + aam, abs(y))) * (1.0 - smoothstep(0.92, 1.05, abs(t))) * side;
      vec3 mouthCol = mix(vec3(0.42, 0.13, 0.3), vec3(1.0, 0.5, 0.64), (1.0 - smoothstep(0.0, 0.6, (y + open) / max(open, 1e-3) * 1.4)) * 0.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, mouthCol, inside);
      diffuseColor.rgb = mix(diffuseColor.rgb, ink * 1.8 + vec3(0.14, 0.03, 0.1), smile * (1.0 - inside));
      faceMask = max(faceMask, max(inside, smile) * 2.0);
    }
  }
`;

const FRAG_GLOW = /* glsl */`
  #include <emissivemap_fragment>
  {
    vec3 V = normalize(vViewPosition);
    float fr = pow(1.0 - clamp(abs(dot(normal, V)), 0.0, 1.0), 2.4);
    float notFace = 1.0 - clamp(faceMask, 0.0, 1.0);
    float fin = step(2.5, vZone);
    totalEmissiveRadiance = diffuseColor.rgb * (uGlow + 0.06 * fin) * notFace + uRimColor * fr * uRim * notFace;
    totalEmissiveRadiance += vec3(1.0) * glint * 0.85;
  }
`;

const FRAG_TONE = /* glsl */`
  {
    float body = 1.0 - clamp(faceMask, 0.0, 1.0);
    outgoingLight *= 1.0 - 0.62 * eyeDark;
    float L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
    float Lk = L > uKnee ? uKnee + (L - uKnee) * 0.45 : L;
    vec3 c = outgoingLight * (Lk / max(L, 1e-4));
    c = max(vec3(0.0), Lk + (c - Lk) * uSat);
    outgoingLight = mix(outgoingLight, c, body);
  }
`;

/** @returns {{material, U}} U: uniforms driven by index.js / face.js every frame */
export function makeWhaleMaterial() {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.44, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.3,
    sheen: 0.3, sheenRoughness: 0.5, sheenColor: new THREE.Color('#e6dcff'), envMapIntensity: 0.55,
  });
  const eyeV = new THREE.Vector3(0, 1, 0).addScaledVector(FACE.eyeN, -FACE.eyeN.y).normalize();
  const eyeU = new THREE.Vector3().crossVectors(eyeV, FACE.eyeN).normalize();
  const U = {
    uTime: { value: 0 }, uWaveAmp: { value: 0 }, uWavePhase: { value: 0 }, uWaveK: { value: 2.3 }, uBreath: { value: 0 },
    uThroat: { value: 0 }, uSing: { value: 0 },
    uBend: { value: new THREE.Vector2() }, uHead: { value: new THREE.Vector2() },
    uFlipL: { value: new THREE.Vector2() }, uFlipR: { value: new THREE.Vector2() },
    uLid: { value: 0 }, uLow: { value: 0 }, uLine: { value: new THREE.Vector2(-0.28, 0.3) }, uHappy: { value: 0 },
    uBlush: { value: 0.45 }, uMouth: { value: 0 }, uGlow: { value: 0.13 }, uRim: { value: 0.3 },
    uRimColor: { value: new THREE.Color('#f3eeff') }, uKnee: { value: 0.74 }, uSat: { value: 1.42 },
    uEyeC: { value: FACE.eyeC }, uEyeN: { value: FACE.eyeN }, uEyeU: { value: eyeU }, uEyeV: { value: eyeV }, uEyeR: { value: FACE.eyeR },
    uCheek: { value: FACE.cheek }, uCheekR: { value: FACE.cheekR },
    uMouthP: { value: FACE.mouth },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = VERT_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal;\nvRestN = normal;\nvec3 whPos = whaleDeform(position, objectNormal, _zone);\nvRest = position; vZone = _zone;')
      .replace('#include <begin_vertex>', 'vec3 transformed = whPos;');
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_FACE)
      .replace('#include <emissivemap_fragment>', FRAG_GLOW)
      .replace('#include <opaque_fragment>', FRAG_TONE + '#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'cheesecake-whale-2';
  return { material: m, U };
}

/** The same soft pastel treatment for the plain vertex-coloured parts (topping, home). */
export function pastel(material, { glow = 0.18, knee = 0.76, sat = 1.3, key = 'pastel' } = {}) {
  material.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(3)};`)
      .replace('#include <opaque_fragment>', `{
        float L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
        float Lk = L > ${knee.toFixed(3)} ? ${knee.toFixed(3)} + (L - ${knee.toFixed(3)}) * 0.45 : L;
        outgoingLight *= Lk / max(L, 1e-4);
        outgoingLight = max(vec3(0.0), Lk + (outgoingLight - Lk) * ${sat.toFixed(3)});
      }
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `whale-${key}-${glow}-${knee}-${sat}`;
  return material;
}
