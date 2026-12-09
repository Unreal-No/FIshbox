// materials.js: the starfish's surfaces.
// - bodyMaterial: the iced cookie. The vertex shader bends the arms (deform.js) and rebuilds the
//   normals. The fragment shader paints the decoration from the rest position, so it stays crisp
//   whatever the bake resolution: smooth glossy flood icing (uIcing) inside a satin piped outline
//   on the front, a golden biscuit (uCookie) that browns toward its baked edges and back with a
//   fine crumb speckle; the sugar pearls and sprinkles (zone 'deco') keep their baked colours.
// - eyeMaterial, canvas helpers and the contact shadow follow the crab's (same tank, same look).
import * as THREE from 'three';
import { DEFORM_GLSL, makeArms } from './deform.js';

export const PALETTE = {
  icing: '#ff83a7',    // flood icing (also the eyelids)
  cookie: '#e0a056',
  ink: '#5b2c3f',
  blush: '#ff7f9a',
  jar: '#a9e4d2',      // pastel mint ceramic
  jarBand: '#ffc2d4',
};

/**
 * The iced-cookie body. U.arms (5 × {curl, bend, stretch}) and U.ripple are written by the rig.
 */
export function bodyMaterial() {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.62, metalness: 0, envMapIntensity: 0.55,
    sheen: 0.12, sheenColor: new THREE.Color('#fff1e4'), sheenRoughness: 0.55,
    clearcoat: 0.35, clearcoatRoughness: 0.35,
  });
  const U = {
    uCurl: { value: [0, 0, 0, 0, 0] }, uBend: { value: [0, 0, 0, 0, 0] }, uStretch: { value: [1, 1, 1, 1, 1] },
    uRipple: { value: new THREE.Vector3(0, 0, 38) }, uGlow: { value: 0.1 },
    uIcing: { value: new THREE.Color(PALETTE.icing) }, uCookie: { value: new THREE.Color(PALETTE.cookie) },
  };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float _zone;
        varying float vZone;
        varying vec3 vObj;
        varying float vEdge;
        ${DEFORM_GLSL}`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        // bend the arms, and rebuild the normal from two nearby bent points
        vec3 p0 = position;
        vec3 n0 = normalize(normal);
        vec3 t1 = normalize(abs(n0.z) < 0.9 ? cross(n0, vec3(0.0, 0.0, 1.0)) : cross(n0, vec3(1.0, 0.0, 0.0)));
        vec3 t2 = cross(n0, t1);
        vec3 bp = starDeform(p0);
        vec3 b1 = starDeform(p0 + t1 * 0.004);
        vec3 b2 = starDeform(p0 + t2 * 0.004);
        vec3 objectNormal = normalize(cross(b1 - bp, b2 - bp));
        if (dot(objectNormal, n0) < -0.2 && length(p0.xy) < 0.12) objectNormal = n0;
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif`)
      .replace('#include <begin_vertex>', `vec3 transformed = bp;
        vZone = _zone; vObj = position; vEdge = n0.z;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        uniform float uGlow;
        uniform vec3 uIcing;
        uniform vec3 uCookie;
        varying float vZone;
        varying vec3 vObj;
        varying float vEdge;
        float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float vnoise(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float sdSeg(vec2 p, vec2 a, vec2 b, out float t) { vec2 pa = p - a, ba = b - a; t = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * t); }
        // the biscuit outline in the XY plane (signed distance): the same star as specs/gen.mjs (ARM)
        float star2d(vec2 p) {
          float d = 1e3;
          for (int k = 0; k < 5; k++) {
            float a = 1.5707963 + 1.2566371 * float(k);
            vec2 dir = vec2(cos(a), sin(a)); float t;
            float v = sdSeg(p, dir * 0.08, dir * 0.318, t) - mix(0.118, 0.074, t);
            float h = max(0.08 - abs(d - v), 0.0) / 0.08;
            d = min(d, v) - h * h * 0.02;
          }
          return d;
        }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        // The decoration is drawn from the rest position (crisp at any bake resolution): the flood
        // icing fills the star inside the piped outline on the front, the piping is a band just
        // inside the biscuit edge, and the pearls and sprinkles (zone 'deco') keep their own colour.
        float sd = star2d(vObj.xy);
        float front = smoothstep(0.04, 0.05, vObj.z) * smoothstep(0.0, 0.25, vEdge);
        float zPipe = front * (1.0 - smoothstep(0.0135, 0.0165, abs(sd + 0.022)));
        float zIcing = front * smoothstep(-0.0335, -0.0375, sd);
        float zDeco = smoothstep(2.4, 2.8, vZone);
        zPipe *= 1.0 - zDeco; zIcing *= 1.0 - zDeco;
        float zCookie = clamp(1.0 - zPipe - zIcing - zDeco, 0.0, 1.0);
        {
          // biscuit: browner toward the baked rim and on the back, a fine crumb speckle
          float crumb = vnoise(vObj * 90.0) * 0.6 + vnoise(vObj * 210.0) * 0.4;
          float bake = smoothstep(0.75, 0.05, abs(vEdge)) * 0.6 + smoothstep(0.0, -0.06, vObj.z) * 0.25 + smoothstep(-0.03, 0.0, sd) * 0.25;
          vec3 ck = uCookie * mix(vec3(1.0), vec3(0.8, 0.62, 0.46), clamp(bake, 0.0, 1.0)) * (0.92 + 0.13 * crumb);
          // icing: a touch lighter where it domes up, a whisper of sugary sparkle
          float glint = smoothstep(0.93, 0.99, vnoise(vObj * 260.0));
          vec3 ic = mix(uIcing, mix(uIcing, vec3(1.0), 0.14), smoothstep(0.06, 0.092, vObj.z)) + vec3(0.06) * glint;
          vec3 pp = vec3(1.0, 0.985, 0.965);
          diffuseColor.rgb = ck * zCookie + ic * zIcing + pp * zPipe + diffuseColor.rgb * zDeco;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.34, zIcing + zPipe);
        roughnessFactor = mix(roughnessFactor, 0.78, zCookie);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= (1.0 - zCookie);
        #endif`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uGlow;');
  };
  m.customProgramCacheKey = () => 'starfish-body1';
  return m;
}

/** write a pose's arm parameters into the body material */
export function setArms(mat, arms, ripple) {
  const U = mat.userData.U;
  for (let k = 0; k < 5; k++) { U.uCurl.value[k] = arms[k].curl; U.uBend.value[k] = arms[k].bend; U.uStretch.value[k] = arms[k].stretch; }
  if (ripple) U.uRipple.value.set(ripple.amp, ripple.phase, ripple.k ?? 38);
}
export { makeArms };

/** zone-tinted surface (the jar's little cookies: icing takes the instance colour) */
export function tintedMaterial(o = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: o.rough ?? 0.6, metalness: 0, envMapIntensity: 0.5,
    sheen: 0.2, sheenColor: new THREE.Color('#fff4ee'), sheenRoughness: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.4,
  });
  const U = { uZoneMix: { value: new THREE.Vector4(...(o.zoneMix ?? [0, 1, 0, 0])) }, uGlow: { value: o.glow ?? 0.15 } };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _zone;\nuniform vec4 uZoneMix;')
      .replace('#include <color_vertex>', /* glsl */`#include <color_vertex>
        #if defined( USE_COLOR ) && defined( USE_INSTANCING_COLOR )
          vColor.rgb /= max(instanceColor.rgb, vec3(1e-3));
          float z = _zone;
          vec4 sel = vec4(step(z, 0.5), step(0.5, z) * step(z, 1.5), step(1.5, z) * step(z, 2.5), step(2.5, z));
          vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, dot(uZoneMix, sel));
          vColor.rgb = mix(vColor.rgb, vec3(0.745, 0.35, 0.095), sel.x); // the biscuit: golden, whatever the bake blurred
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uGlow;');
  };
  m.customProgramCacheKey = () => 'starfish-tinted';
  return m;
}

/**
 * Glossy eyes, drawn by angle on a sphere so the pupil edge is crisp at any distance: a big dark
 * pupil (with a faint violet rim for depth) facing local +Z, and two white glints placed in view
 * space so they stay with the light when the eye turns. uPupil: pupil half-angle.
 */
export function eyeMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: '#fffdf8', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9 });
  const U = { uPupil: { value: 0.8 } };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEyeL;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEyeL = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vEyeL;\nuniform float uPupil;')
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
      {
        vec3 d = normalize(vEyeL);
        float a = acos(clamp(d.z, -1.0, 1.0));
        float aa = fwidth(a) * 1.2 + 1e-4;
        float pupil = 1.0 - smoothstep(uPupil - aa, uPupil + aa, a);
        float rim = smoothstep(uPupil * 0.55, uPupil, a);
        vec3 pc = mix(vec3(0.05, 0.035, 0.08), vec3(0.24, 0.14, 0.3), rim * rim);
        diffuseColor.rgb = mix(diffuseColor.rgb, pc, pupil);
        vec3 n = normalize(normal);
        float g1 = smoothstep(0.958, 0.97, dot(n, normalize(vec3(-0.42, 0.5, 0.76))));
        float g2 = smoothstep(0.989, 0.993, dot(n, normalize(vec3(0.3, -0.28, 0.91))));
        totalEmissiveRadiance += vec3(1.0) * max(g1, g2 * 0.95) * 1.6 + diffuseColor.rgb * 0.1 * (1.0 - pupil);
      }`);
  };
  m.customProgramCacheKey = () => 'starfish-eye';
  return m;
}

/* ---------- soft canvas textures ---------- */
export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.userData.redraw = (fn) => { g.clearRect(0, 0, w, h); fn(g, w, h); t.needsUpdate = true; };
  return t;
}
export function gauss(g, cx, cy, rx, ry, a, rgb, sigma = 0.55) {
  g.save(); g.translate(cx, cy); g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (let i = 0; i <= 16; i++) { const x = i / 16; gr.addColorStop(x, `rgba(${rgb},${(a * Math.exp(-x * x / (sigma * sigma)) * (1 - x ** 4)).toFixed(4)})`); }
  g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore();
}
/** a soft contact shadow lying on the floor (XZ plane) */
export function shadowMesh(w, d, draw) {
  const tex = canvasTexture(256, Math.round(256 * d / w), draw);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.raycast = () => {}; m.renderOrder = -1;
  return m;
}

// Eyelid lash line (the lids are SphereGeometry caps around +Y, front +Z, rim just below the equator;
// instances 0-1 are the upper lids). Drawn on the upper lid in its own frame so it rides the lid:
// along the rim while the lid droops or blinks, a soft U (bottom at the rim, ends up the lid) when
// the eye is shut, a ^ arch when happy, with a soft crease above it. Returns the uniforms face.js
// drives: uLidOn (line strength), uLidU (rim line -> U), uLidHappy (-> ^).
export function inkLids(mat, ink) {
  const U = { uLidOn: { value: 0 }, uLidU: { value: 0 }, uLidHappy: { value: 0 }, uLidInk: { value: new THREE.Color(ink) } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLidP, vLidQ;\nvarying float vLidUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLidP = position;
        vLidUp = gl_InstanceID < 2 ? 1.0 : 0.0;
        {
          // an upright frame facing out of the eye (the stalk may roll the lid's own frame)
          mat3 im = mat3(instanceMatrix);
          vec3 f = normalize(im * vec3(0.0, 0.04, gl_InstanceID < 2 ? 1.0 : -1.0)); // the stalk's front (rig.js tilts shut lids 0.04 past it)
          vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), f)), u = cross(f, r), d = im * position;
          vLidQ = vec3(dot(d, r), dot(d, u), dot(d, f));
        }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLidP, vLidQ;\nvarying float vLidUp;\nuniform float uLidOn, uLidU, uLidHappy;\nuniform vec3 uLidInk;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      float lidInk = 0.0;
      {
        float face = gl_FrontFacing ? 1.0 : 0.0;
        // open or blinking: a lash along the upper lid's rim (the lid's own frame)
        vec3 q = normalize(vLidP);
        float el = asin(clamp(q.y, -1.0, 1.0)), az = atan(q.x, q.z);
        float t = clamp(abs(az) / 1.05, 0.0, 1.0), t2 = t * t;
        float w = 0.052 * (1.0 - 0.55 * t2);
        float aa = fwidth(el) * 1.2 + 1e-4;
        float rim = (1.0 - smoothstep(w - aa, w + aa, abs(el + 0.025))) * vLidUp * (1.0 - smoothstep(0.86, 1.0, t));
        // shut: an upright U (or ^ when happy) across both lids, with a soft crease above it
        vec3 Q = normalize(vLidQ);
        float el2 = asin(clamp(Q.y, -1.0, 1.0)), az2 = atan(Q.x, Q.z);
        float s = clamp(abs(az2) / 1.05, 0.0, 1.0), s2 = s * s;
        float yc = mix(0.0 + 0.44 * s2, 0.42 - 0.47 * s2, uLidHappy);
        float w2 = 0.064 * (1.0 - 0.55 * s2) * (1.0 + 0.12 * uLidHappy);
        float aa2 = fwidth(el2) * 1.2 + 1e-4;
        float shut = (1.0 - smoothstep(w2 - aa2, w2 + aa2, abs(el2 - yc))) * (1.0 - smoothstep(0.86, 1.0, s));
        lidInk = max(rim * (1.0 - uLidU), shut * uLidU) * uLidOn * face;
        float above = el2 - yc - w2;
        diffuseColor.rgb *= 1.0 - 0.13 * uLidU * uLidOn * face * (1.0 - s2) * step(0.0, above) * exp(-above / 0.1) * smoothstep(0.0, 0.03, above);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLidInk, lidInk);
      }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.0 - lidInk;');
  };
  mat.customProgramCacheKey = () => 'lid-ink';
  return U;
}
