// material.js: the ice-cream narwhal's surface, its body deformation and its painted face.
// Body mesh frame (specs/body.json): forward +X (snout x≈0.55, fluke tip x≈-0.75), up +Y, left
// flank +Z. Zones: 0 body, 1 belly, 2 eye, 3 fin (flippers), 4 fluke.
//
// Deformation (vertex shader, in the rest frame, normals rotated with it; deform() is its JS twin so
// the tusk, the blowhole and the eating point ride the body exactly):
//   0. breath: the trunk swells a touch (sleepy breathing, the gulp);
//   1. head turn: the front of the body yaws/pitches about a pivot behind the eyes (gaze, the boop nod);
//   2. fluke stroke: a VERTICAL wave travelling from the chest to the fluke, amplitude growing toward
//      the tail (a whale swims up-and-down, unlike the side-to-side shark);
//   3. bend: one circular bend of the whole body about the mid body, toward any direction across it
//      (uBend.x toward +Z: curl while swinging round; uBend.y toward +Y: arch / droop over the scoops).
// Face (fragment shader, in the rest frame): two big glossy eyes with highlights, lids (blink, sleepy,
// happy ^), blush, a small smile that opens for munching, faint vanilla-bean flecks on the back.
// Surface: soft-serve satin (a velvety sheen, a light clearcoat), a soft inner glow and a light rim.
import * as THREE from 'three';

// face layout in the rest frame (eyes mirrored across z = 0); measured against specs/body.json
export const FACE = {
  eyeC: new THREE.Vector3(0.39, 0.05, 0.125),            // centre of the eye bulge sphere
  eyeN: new THREE.Vector3(0.78, 0.2, 0.6).normalize(),  // where the painted eye looks out
  eyeR: new THREE.Vector2(0.6, 0.7),                     // eye ellipse, in sines of the angle from eyeC
  cheek: new THREE.Vector3(0.43, -0.05, 0.17), cheekR: new THREE.Vector3(0.075, 0.05, 0.08),
  mouthY: -0.075, mouthW: 0.13, mouthX: 0.38,              // mouth centre height, half width, painted where x > mouthX
  mouthTip: new THREE.Vector3(0.53, -0.08, 0),           // where the candy is munched
  blowhole: new THREE.Vector3(0.12, 0.29, 0),            // the spout comes out here
  tuskBase: new THREE.Vector3(0.47, 0.13, 0),            // the tusk grows from here...
  tuskDir: new THREE.Vector3(Math.cos(0.2), Math.sin(0.2), 0), // ...this way (a little upward)
};

export const XM = -0.05; // the mid body: the bend pivots here

const VERT_HEAD = /* glsl */`
uniform float uWaveAmp, uWavePhase, uWaveK, uBreath;
uniform vec2 uBend, uHead;
attribute float _zone;
varying vec3 vRest;
varying float vZone;
vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
float waveAt(float x) {
  float u = clamp((0.25 - x) / 1.0, 0.0, 1.0);
  return uWaveAmp * (0.06 + 0.94 * u * u) * sin(uWavePhase - uWaveK * u);
}
vec3 narDeform(vec3 p, inout vec3 n) {
  float x0 = p.x;
  // 0. breath
  float bw = uBreath * (1.0 - smoothstep(0.12, 0.5, abs(x0 + 0.02)));
  vec3 q = vec3(p.x, (p.y + 0.02) * (1.0 + bw) - 0.02, p.z * (1.0 + 0.8 * bw));
  // 1. head turn
  float hw = smoothstep(-0.1, 0.3, x0);
  q -= vec3(0.06, 0.0, 0.0);
  float ay = uHead.x * hw, ap = uHead.y * hw;
  q.xz = rot2(q.xz, ay); n.xz = rot2(n.xz, ay);
  q.xy = rot2(q.xy, ap); n.xy = rot2(n.xy, ap);
  q += vec3(0.06, 0.0, 0.0);
  // 2. fluke stroke (vertical)
  float wy = waveAt(x0);
  float slope = (waveAt(x0 + 0.01) - waveAt(x0 - 0.01)) / 0.02;
  q.y += wy;
  n.xy = rot2(n.xy, atan(slope));
  // 3. bend about the mid body
  float k = length(uBend);
  if (k > 1e-4) {
    vec2 d = uBend / k; // (z, y) direction of the bend
    float R = 1.0 / k, xm = ${XM.toFixed(3)};
    float w = q.z * d.x + q.y * d.y;
    float phi = k * (q.x - xm), r = R - w;
    float w2 = R - r * cos(phi);
    q.x = xm + r * sin(phi);
    q.z += d.x * (w2 - w); q.y += d.y * (w2 - w);
    float nw = n.z * d.x + n.y * d.y;
    vec2 nn = rot2(vec2(n.x, nw), phi);
    n.x = nn.x; n.z += d.x * (nn.y - nw); n.y += d.y * (nn.y - nw);
  }
  return q;
}
`;

/* the JS twin of narDeform (positions only) */
const rot2 = (a, b, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return [a * c - b * s, a * s + b * c]; };
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/**
 * @param {THREE.Vector3} p rest-frame point (not modified) @param {object} U uniforms @param {THREE.Vector3} out
 */
export function deform(p, U, out) {
  const x0 = p.x;
  const waveAt = (x) => { const u = Math.min(1, Math.max(0, (0.25 - x) / 1.0)); return U.uWaveAmp.value * (0.06 + 0.94 * u * u) * Math.sin(U.uWavePhase.value - U.uWaveK.value * u); };
  const bw = U.uBreath.value * (1 - sstep(0.12, 0.5, Math.abs(x0 + 0.02)));
  let qx = p.x, qy = (p.y + 0.02) * (1 + bw) - 0.02, qz = p.z * (1 + 0.8 * bw);
  const hw = sstep(-0.1, 0.3, x0);
  qx -= 0.06;
  [qx, qz] = rot2(qx, qz, U.uHead.value.x * hw);
  [qx, qy] = rot2(qx, qy, U.uHead.value.y * hw);
  qx += 0.06;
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
uniform float uTime, uLid, uLow, uBlush, uMouth, uHappy, uGlow, uRim, uKnee, uSat, uFleck;
uniform vec2 uLine;
uniform vec3 uEyeC, uEyeN, uEyeU, uEyeV, uCheek, uCheekR, uRimColor;
uniform vec2 uEyeR;
uniform vec3 uMouthP; // y centre, half width, min x
varying vec3 vRest;
varying float vZone;
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
`;

const FRAG_FACE = /* glsl */`
  float faceMask = 0.0, glint = 0.0, eyeDark = 0.0;
  {
    vec3 pr = vec3(vRest.x, vRest.y, abs(vRest.z));
    /* vanilla-bean flecks: a few faint, slightly elongated specks on the back and flanks */
    {
      vec3 sp = vRest * vec3(17.0, 19.0, 19.0);
      vec3 cell = floor(sp);
      float h = hash13(cell + 11.0);
      vec3 jit = vec3(hash13(cell + 2.3), hash13(cell + 4.1), hash13(cell + 6.7)) * 0.5 + 0.25;
      vec3 dv = fract(sp) - jit;
      float ang = h * 31.0;
      vec2 r2 = vec2(dv.x * cos(ang) - dv.z * sin(ang), dv.y);
      float d = length(vec3(r2.x * 0.55, r2.y, dv.x * sin(ang) + dv.z * cos(ang)));
      float where = smoothstep(-0.06, 0.1, vRest.y) * (1.0 - smoothstep(0.22, 0.34, vRest.x)) * step(vZone, 0.5);
      float fleck = step(0.45, h) * (1.0 - smoothstep(0.15, 0.23, d)) * where;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.05, 0.17), uFleck * fleck);
    }
    /* blush (under the eyes) */
    float bl = (1.0 - smoothstep(0.2, 1.1, length((pr - uCheek) / uCheekR))) * uBlush;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.5, 0.66), 0.8 * bl);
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
    vec3 ink = vec3(0.04, 0.035, 0.1);
    vec3 eyeCol = mix(ink, vec3(0.3, 0.26, 0.66), smoothstep(-0.35, -0.95, e.y) * 0.8);
    float h1 = 1.0 - smoothstep(0.18, 0.25, length((e - vec2(0.26, 0.36)) * vec2(1.0, 0.85)));
    float h2 = 1.0 - smoothstep(0.07, 0.11, length(e - vec2(-0.3, -0.38)));
    float hl = max(h1, 0.9 * h2);
    eyeCol = mix(eyeCol, vec3(1.0), hl);
    diffuseColor.rgb = mix(diffuseColor.rgb, eyeCol, eyeVis);
    glint = hl * eyeVis;
    eyeDark = eyeVis * (1.0 - hl);
    float lw = 0.09 * (1.0 - 0.45 * x2) + 0.03 * uHappy;
    float line = (1.0 - smoothstep(lw - aay, lw + aay, abs(e.y - yU))) * smoothstep(0.04, 0.2, uLid) * (1.0 - smoothstep(0.92, 1.08, rho)) * front;
    diffuseColor.rgb = mix(diffuseColor.rgb, ink * 1.6, line);
    faceMask = max(inEye, line);
    /* mouth: a small smile under the rounded snout, opening for the munch */
    if (vRest.x > uMouthP.z) {
      float t = vRest.z / uMouthP.y, t2 = t * t;
      float y = vRest.y - uMouthP.x;
      float yUp = 0.024 * t2 - 0.004;
      float yLo = yUp - uMouth * 0.08 * max(0.0, 1.0 - 0.85 * t2 * t2);
      float aam = fwidth(y) * 1.2 + 1e-4;
      float inside = step(t2, 1.0) * smoothstep(yLo - aam, yLo + aam, y) * (1.0 - smoothstep(yUp - aam, yUp + aam, y));
      float lineW = 0.0055 * (1.0 - 0.6 * t2);
      float smile = (1.0 - smoothstep(lineW - aam, lineW + aam, abs(y - yUp))) * (1.0 - smoothstep(0.95, 1.12, abs(t)));
      vec3 mouthCol = vec3(0.5, 0.16, 0.3);
      float tg = (1.0 - smoothstep(0.5, 0.62, length(vec2(t * 0.85, (y - yLo) / max(0.004, yUp - yLo) * 1.3))));
      mouthCol = mix(mouthCol, vec3(1.0, 0.5, 0.64), tg * step(0.05, uMouth));
      diffuseColor.rgb = mix(diffuseColor.rgb, mouthCol, inside);
      diffuseColor.rgb = mix(diffuseColor.rgb, ink * 1.8 + vec3(0.14, 0.03, 0.08), smile * (1.0 - inside));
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
    float fin = step(2.5, vZone); // flippers and fluke: thinner, a touch more glow
    totalEmissiveRadiance = diffuseColor.rgb * (uGlow + 0.06 * fin) * notFace + uRimColor * fr * uRim * notFace;
    totalEmissiveRadiance += vec3(1.0) * glint * 0.85;
  }
`;

// keep the pastel from bleaching to white under the room light (face excluded)
const FRAG_TONE = /* glsl */`
  {
    float body = 1.0 - clamp(faceMask, 0.0, 1.0);
    outgoingLight *= 1.0 - 0.5 * eyeDark; // keep the eyes deep and glossy under the sheen and the room light
    float L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
    float Lk = L > uKnee ? uKnee + (L - uKnee) * 0.45 : L;
    vec3 c = outgoingLight * (Lk / max(L, 1e-4));
    c = max(vec3(0.0), Lk + (c - Lk) * uSat);
    outgoingLight = mix(outgoingLight, c, body);
  }
`;

/** @returns {{material, U}} U: uniforms driven by index.js / face.js every frame */
export function makeNarwhalMaterial() {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.42, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.28,
    sheen: 0.0, sheenRoughness: 0.5, sheenColor: new THREE.Color("#c9d4ff"), envMapIntensity: 0.55,
  });
  const eyeV = new THREE.Vector3(0, 1, 0).addScaledVector(FACE.eyeN, -FACE.eyeN.y).normalize();
  const eyeU = new THREE.Vector3().crossVectors(eyeV, FACE.eyeN).normalize();
  const U = {
    uTime: { value: 0 }, uWaveAmp: { value: 0 }, uWavePhase: { value: 0 }, uWaveK: { value: 2.6 }, uBreath: { value: 0 },
    uBend: { value: new THREE.Vector2() }, uHead: { value: new THREE.Vector2() },
    uLid: { value: 0 }, uLow: { value: 0 }, uLine: { value: new THREE.Vector2(-0.28, 0.3) }, uHappy: { value: 0 },
    uBlush: { value: 0.45 }, uMouth: { value: 0 }, uGlow: { value: 0.2 }, uRim: { value: 0.32 }, uFleck: { value: 0.45 },
    uRimColor: { value: new THREE.Color('#f1ecff') }, uKnee: { value: 0.74 }, uSat: { value: 1.35 },
    uEyeC: { value: FACE.eyeC }, uEyeN: { value: FACE.eyeN }, uEyeU: { value: eyeU }, uEyeV: { value: eyeV }, uEyeR: { value: FACE.eyeR },
    uCheek: { value: FACE.cheek }, uCheekR: { value: FACE.cheekR },
    uMouthP: { value: new THREE.Vector3(FACE.mouthY, FACE.mouthW, FACE.mouthX) },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = VERT_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal;\nvec3 narPos = narDeform(position, objectNormal);\nvRest = position; vZone = _zone;')
      .replace('#include <begin_vertex>', 'vec3 transformed = narPos;');
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_FACE)
      .replace('#include <emissivemap_fragment>', FRAG_GLOW)
      .replace('#include <opaque_fragment>', FRAG_TONE + '#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'icecream-narwhal-1';
  return { material: m, U };
}

/**
 * The same soft pastel treatment for the plain vertex-coloured parts (tusk, home): a glow of the
 * paint's own colour and a luminance knee that keeps the pastels from bleaching.
 */
export function pastel(material, { glow = 0.18, knee = 0.74, sat = 1.3, key = 'pastel' } = {}) {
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
  material.customProgramCacheKey = () => `narwhal-${key}-${glow}-${knee}-${sat}`;
  return material;
}
