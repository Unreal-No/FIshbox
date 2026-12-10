// materials.js: the crab's surfaces. Every baked model has neutral vertex colours and a `_zone`
// attribute; the material tints each zone by its own weight, so one macaron bake serves the crab
// and every macaron in the tower (each a different pastel), and the claws take the shell colour
// while their sprinkles keep theirs.
import * as THREE from 'three';

export const PALETTE = {
  shell: '#ff8f72',     // the crab: a peach macaron (lighting lifts these into pastels)
  limb: '#ff8466',      // legs, arms and eyestalks, a touch deeper than the shell
  limbTip: '#ffc9b4',
  cream: '#fff3e2',
  blush: '#ff7f9a',
  ink: '#5b2c3f',
  tower: ['#97d67a', '#ab8ff0', '#ffd055'], // pistachio, lavender, lemon (bottom → top)
};

/**
 * A soft, sugar-matte surface with a satin sheen. Zone weights say how much of the tint each zone
 * takes (zone index order is the order zones first appear in the spec).
 * @param {{tint?: string, zoneMix?: number[], glow?: number, rough?: number, gloss?: number}} o
 */
export function tintedMaterial(o = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: o.rough ?? 0.6, metalness: 0, envMapIntensity: 0.5,
    sheen: 0.12, sheenColor: new THREE.Color('#fff4ee'), sheenRoughness: 0.6,
    clearcoat: o.gloss ?? 0.06, clearcoatRoughness: 0.5,
  });
  const U = {
    uTint: { value: new THREE.Color(o.tint ?? '#ffffff') },
    uZoneMix: { value: new THREE.Vector4(...(o.zoneMix ?? [1, 0.2, 0, 0])) },
    uGlow: { value: o.glow ?? 0.16 },
  };
  m.userData.U = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _zone;\nuniform vec3 uTint;\nuniform vec4 uZoneMix;')
      .replace('#include <color_vertex>', /* glsl */`#include <color_vertex>
        #if defined( USE_COLOR )
          // (works with the vec3 and the vec4 vColor of different three.js versions)
          #ifdef USE_INSTANCING_COLOR
            vColor.rgb /= max(instanceColor.rgb, vec3(1e-3)); // the default chunk tinted everything
            vec3 tint = instanceColor.rgb;
          #else
            vec3 tint = uTint;
          #endif
          float z = _zone;
          vec4 sel = vec4(step(z, 0.5), step(0.5, z) * step(z, 1.5), step(1.5, z) * step(z, 2.5), step(2.5, z));
          vColor.rgb *= mix(vec3(1.0), tint, dot(uZoneMix, sel));
        #endif`);
    // a little self-light from the surface colour keeps the pastels bright on the dark sea too
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uGlow;');
  };
  m.customProgramCacheKey = () => 'crab-tinted';
  return m;
}

/** plain vertex-coloured surface (limbs), with the same soft glow */
export function limbMaterial() {
  return tintedMaterial({ tint: '#ffffff', zoneMix: [0, 0, 0, 0], glow: 0.16, rough: 0.55, gloss: 0.08 });
}

/**
 * Glossy eyes, drawn by angle on a sphere so the pupil edge is crisp at any distance: a big dark
 * pupil (with a faint violet rim for depth) facing local +Z, and two white glints placed in view
 * space so they stay with the light when the eye turns. uPupil: pupil half-angle (bigger = cuter).
 */
export function eyeMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: '#fffdf8', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9 });
  const U = { uPupil: { value: 0.78 } };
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
        vec3 pc = mix(vec3(0.045, 0.035, 0.085), vec3(0.2, 0.15, 0.36), rim * rim);
        diffuseColor.rgb = mix(diffuseColor.rgb, pc, pupil);
        // glints: fixed in view space (the key light is upper left, in front)
        vec3 n = normalize(normal);
        float g1 = smoothstep(0.962, 0.972, dot(n, normalize(vec3(-0.42, 0.5, 0.76))));
        float g2 = smoothstep(0.990, 0.994, dot(n, normalize(vec3(0.3, -0.28, 0.91))));
        totalEmissiveRadiance += vec3(1.0) * max(g1, g2 * 0.95) * 1.6 + diffuseColor.rgb * 0.1 * (1.0 - pupil);
      }`);
  };
  m.customProgramCacheKey = () => 'crab-eye2';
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
