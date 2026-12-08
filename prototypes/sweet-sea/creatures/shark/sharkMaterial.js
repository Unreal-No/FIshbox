// sharkMaterial.js: the gummy shark's surface, its body deformation and its painted face.
// Body mesh frame (specs/body.json): forward +X (snout x≈0.56, tail tip x≈-0.8), up +Y, left flank +Z.
//
// Deformation (vertex shader, all in the rest frame, normals rotated with it):
//   1. head turn: the front of the body (eyes, snout) yaws/pitches about a pivot behind the eyes,
//      weighted smoothly from the mid body to the snout (gaze, looking around, the chomp nod);
//   2. swimming: a lateral wave travelling from head to tail, amplitude growing toward the tail, so
//      the tail sweeps far more than the head;
//   3. bend: one circular bend of the whole body about the mid body, in any direction across the
//      body (uBend.x: curvature toward +Z = sideways curl; uBend.y: toward +Y = arching nose and tail
//      up). Turning, the body curls into the turn; at home it bends down over the donut rim.
// Face (fragment shader, painted on the sculpted eye bulges and snout, in the rest frame so it
// follows every deformation): two big glossy eyes with highlights, eyelids (blink, sleepy, happy ^),
// blush, a small smile that opens into a happy mouth with a tongue and two tiny rounded teeth.
// Surface: glossy gummy (clearcoat), a soft inner glow and a light rim, and a twinkling sugar coat.
import * as THREE from 'three';

// face layout in the rest frame (eyes mirrored across z = 0); measured against specs/body.json
export const FACE = {
  eyeC: new THREE.Vector3(0.44, 0.08, 0.1),             // centre of the eye bulge sphere
  eyeN: new THREE.Vector3(0.78, 0.22, 0.58).normalize(), // where the painted eye looks out
  eyeR: new THREE.Vector2(0.68, 0.78),                    // eye ellipse, in sines of the angle from eyeC
  cheek: new THREE.Vector3(0.45, -0.045, 0.18), cheekR: new THREE.Vector3(0.07, 0.045, 0.07),
  mouthY: -0.08, mouthW: 0.075, mouthX: 0.36,             // mouth centre height, half width, painted where x > mouthX
  mouthTip: new THREE.Vector3(0.53, -0.1, 0),            // for eating (sugar is eaten here)
};

const VERT_HEAD = /* glsl */`
uniform float uWaveAmp, uWavePhase, uWaveK;
uniform vec2 uBend, uHead;
attribute float _zone;
varying vec3 vRest;
varying float vZone;
vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
float waveAt(float x) {
  float u = clamp((0.45 - x) / 1.25, 0.0, 1.0);
  return uWaveAmp * (0.1 + 0.9 * u * u) * sin(uWavePhase - uWaveK * u);
}
vec3 sharkDeform(vec3 p, inout vec3 n) {
  float x0 = p.x;
  // 1. head turn
  float hw = smoothstep(-0.1, 0.32, x0);
  vec3 q = p - vec3(0.06, 0.0, 0.0);
  float ay = uHead.x * hw, ap = uHead.y * hw;
  q.xz = rot2(q.xz, ay); n.xz = rot2(n.xz, ay);
  q.xy = rot2(q.xy, ap); n.xy = rot2(n.xy, ap);
  q += vec3(0.06, 0.0, 0.0);
  // 2. travelling wave
  float wz = waveAt(x0);
  float slope = (waveAt(x0 + 0.01) - waveAt(x0 - 0.01)) / 0.02;
  q.z += wz;
  n.xz = rot2(n.xz, atan(slope));
  // 3. bend about the mid body
  float k = length(uBend);
  if (k > 1e-4) {
    vec2 d = uBend / k; // (z, y) direction of the bend
    float R = 1.0 / k, xm = -0.05;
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

const FRAG_HEAD = /* glsl */`
uniform float uTime, uLid, uLow, uBlush, uMouth, uSparkle, uGlow, uRim, uKnee, uSat;
uniform vec2 uLine;
uniform vec3 uEyeC, uEyeN, uEyeU, uEyeV, uCheek, uCheekR, uRimColor;
uniform vec2 uEyeR;
uniform vec3 uMouthP; // y centre, half width, min x
varying vec3 vRest;
varying float vZone;
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y), e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c) { vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
`;

// paint the face over the vertex colour; sets faceMask (where the sugar coat stays off) and glint
const FRAG_FACE = /* glsl */`
  float faceMask = 0.0, glint = 0.0, eyeDark = 0.0;
  {
    /* blue-raspberry gummy: the baked aqua turned toward a deeper cobalt-raspberry blue, so the shark no
       longer reads as the jelly's twin; the pale belly (low saturation) keeps its icy tint */
    {
      vec3 h = rgb2hsv(diffuseColor.rgb);
      float k = smoothstep(0.12, 0.35, h.y);
      h.x = mix(h.x, h.x + 0.042, k);
      h.y = mix(h.y, min(1.0, h.y * 1.12), k);
      h.z = mix(h.z, h.z * 0.9, k);
      diffuseColor.rgb = hsv2rgb(h);
    }
    vec3 pr = vec3(vRest.x, vRest.y, abs(vRest.z));
    /* blush (under the eyes) */
    float bl = (1.0 - smoothstep(0.25, 1.15, length((pr - uCheek) / uCheekR))) * uBlush;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.45, 0.62), 0.85 * bl);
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
    vec3 ink = vec3(0.02, 0.025, 0.08);
    vec3 eyeCol = mix(ink, vec3(0.16, 0.22, 0.62), smoothstep(-0.2, -0.95, e.y) * 0.85);
    eyeCol *= 1.0 - 0.45 * smoothstep(0.78, 1.0, rho); // a darker limbus: a rounded eyeball, not a flat disc
    // highlights: a big soft one up front, a small one below
    float h1 = 1.0 - smoothstep(0.18, 0.215, length((e - vec2(0.24, 0.36)) * vec2(1.0, 0.85)));
    float h2 = 1.0 - smoothstep(0.07, 0.095, length(e - vec2(-0.3, -0.36)));
    float hl = max(h1, 0.9 * h2);
    eyeCol = mix(eyeCol, vec3(1.0), hl);
    diffuseColor.rgb = mix(diffuseColor.rgb, eyeCol, eyeVis);
    glint = hl * eyeVis;
    eyeDark = eyeVis * (1.0 - hl);
    // lash line along the closing lid, a soft fold above it
    float lw = 0.09 * (1.0 - 0.45 * x2) + 0.03 * uHappy;
    float line = (1.0 - smoothstep(lw - aay, lw + aay, abs(e.y - yU))) * smoothstep(0.04, 0.2, uLid) * (1.0 - smoothstep(0.92, 1.08, rho)) * front;
    diffuseColor.rgb = mix(diffuseColor.rgb, ink * 1.4, line);
    faceMask = max(eyeVis, line); // the closed lid is skin: it keeps the body's tone and glow
    /* mouth */
    if (vRest.x > uMouthP.z) {
      float t = vRest.z / uMouthP.y, t2 = t * t;
      float y = vRest.y - uMouthP.x;
      float yUp = 0.022 * t2 - 0.004;                      // upper lip: a smile, corners up
      float yLo = yUp - uMouth * 0.08 * max(0.0, 1.0 - t2); // lower edge of the open mouth
      float aam = fwidth(y) * 1.2 + 1e-4;
      float inside = step(t2, 1.0) * smoothstep(yLo - aam, yLo + aam, y) * (1.0 - smoothstep(yUp - aam, yUp + aam, y));
      float lineW = 0.0058 * (1.0 - 0.6 * t2);
      float smile = (1.0 - smoothstep(lineW - aam, lineW + aam, abs(y - yUp))) * (1.0 - smoothstep(0.95, 1.12, abs(t)));
      vec3 mouthCol = vec3(0.45, 0.12, 0.25);
      // tongue: a pink mound rising from the lower edge
      float tg = (1.0 - smoothstep(0.5, 0.62, length(vec2(t * 0.85, (y - yLo) / max(0.004, yUp - yLo) * 1.3))));
      mouthCol = mix(mouthCol, vec3(1.0, 0.46, 0.6), tg * step(0.05, uMouth));
      // two tiny rounded teeth hanging from the upper lip
      float th = 0.0;
      for (int i = 0; i < 2; i++) {
        float zc = i == 0 ? -0.36 : 0.36;
        vec2 dd = vec2((t - zc) * uMouthP.y, y - (yUp - 0.004)) / vec2(0.0115, 0.0105);
        th = max(th, (1.0 - smoothstep(0.85, 1.1, length(dd))) * step(-0.004, y - yUp + 0.014));
      }
      mouthCol = mix(mouthCol, vec3(1.0, 0.99, 0.96), th);
      float m = max(inside, th * step(0.02, uMouth) * step(y, yUp));
      diffuseColor.rgb = mix(diffuseColor.rgb, mouthCol, m);
      diffuseColor.rgb = mix(diffuseColor.rgb, ink * 1.6 + vec3(0.12, 0.02, 0.06), smile * (1.0 - m));
      faceMask = max(faceMask, max(m, smile) * 2.0);
    }
  }
`;

const FRAG_GLOW = /* glsl */`
  #include <emissivemap_fragment>
  {
    // gummy: a soft inner glow of its own colour, a light rim, glossy eyes that stay dark
    vec3 V = normalize(vViewPosition);
    float fr = pow(1.0 - clamp(abs(dot(normal, V)), 0.0, 1.0), 2.2);
    float notFace = 1.0 - clamp(faceMask, 0.0, 1.0);
    float fin = step(1.5, vZone) * step(vZone, 2.5); // zone 2 = fin: thinner, so a bit more see-through
    totalEmissiveRadiance = diffuseColor.rgb * (uGlow + 0.1 * fin) * notFace + uRimColor * fr * uRim * (0.6 + 0.4 * fin) * notFace;
    totalEmissiveRadiance += vec3(1.0) * glint * 0.85;
    // sugar coat: tiny crystals that twinkle
    vec3 sp = vRest * 34.0;
    vec3 cell = floor(sp);
    float hh = hash13(cell);
    vec3 jit = vec3(hash13(cell + 1.7), hash13(cell + 3.1), hash13(cell + 5.3)) * 0.6 + 0.2;
    float dd = length(fract(sp) - jit);
    float tw = pow(0.5 + 0.5 * sin(uTime * (1.2 + 2.2 * hh) + hh * 50.0), 8.0);
    float spark = step(0.8, hh) * (1.0 - smoothstep(0.05, 0.16, dd)) * (0.25 + 0.75 * tw);
    totalEmissiveRadiance += vec3(1.0, 0.98, 0.93) * spark * uSparkle * notFace;
  }
`;

// the room light pushes the pastel far past 1.0 and the tone mapper bleaches it to white: compress the
// brightest light and give back saturation, so it stays a clear blue-raspberry candy (face excluded)
const FRAG_TONE = /* glsl */`
  {
    float body = 1.0 - clamp(faceMask, 0.0, 1.0);
    outgoingLight *= 1.0 - 0.6 * eyeDark;
    float L = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
    float Lk = L > uKnee ? uKnee + (L - uKnee) * 0.45 : L;
    vec3 c = outgoingLight * (Lk / max(L, 1e-4));
    c = max(vec3(0.0), Lk + (c - Lk) * uSat);
    outgoingLight = mix(outgoingLight, c, body);
  }
`;

/**
 * @returns {{material, U}} U: uniforms driven by index.js / face.js every frame
 * @returns {{material, U}} U: uniforms driven by index.js / face.js every frame
 */
export function makeSharkMaterial() {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.34, metalness: 0, clearcoat: 0.85, clearcoatRoughness: 0.16,
    sheen: 0.5, sheenRoughness: 0.35, sheenColor: new THREE.Color('#e4ebff'), envMapIntensity: 0.6,
  });
  const eyeV = new THREE.Vector3(0, 1, 0).addScaledVector(FACE.eyeN, -FACE.eyeN.y).normalize();
  const eyeU = new THREE.Vector3().crossVectors(eyeV, FACE.eyeN).normalize(); // toward the snout
  const U = {
    uTime: { value: 0 }, uWaveAmp: { value: 0 }, uWavePhase: { value: 0 }, uWaveK: { value: 4.2 },
    uBend: { value: new THREE.Vector2() }, uHead: { value: new THREE.Vector2() },
    uLid: { value: 0 }, uLow: { value: 0 }, uLine: { value: new THREE.Vector2(-0.28, 0.3) }, uHappy: { value: 0 },
    uBlush: { value: 0.35 }, uMouth: { value: 0.18 }, uSparkle: { value: 1 }, uGlow: { value: 0.18 }, uRim: { value: 0.3 },
    uRimColor: { value: new THREE.Color('#dfe6ff') }, uKnee: { value: 0.7 }, uSat: { value: 1.45 },
    uEyeC: { value: FACE.eyeC }, uEyeN: { value: FACE.eyeN }, uEyeU: { value: eyeU }, uEyeV: { value: eyeV }, uEyeR: { value: FACE.eyeR },
    uCheek: { value: FACE.cheek }, uCheekR: { value: FACE.cheekR },
    uMouthP: { value: new THREE.Vector3(FACE.mouthY, FACE.mouthW, FACE.mouthX) },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = VERT_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal;\nvec3 sharkPos = sharkDeform(position, objectNormal);\nvRest = position; vZone = _zone;')
      .replace('#include <begin_vertex>', 'vec3 transformed = sharkPos;');
    sh.fragmentShader = FRAG_HEAD.replace('uniform float uTime,', 'uniform float uHappy, uTime,') + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_FACE)
      .replace('#include <emissivemap_fragment>', FRAG_GLOW)
      .replace('#include <opaque_fragment>', FRAG_TONE + '#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'gummy-shark-2';
  return { material: m, U };
}
