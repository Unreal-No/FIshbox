// jellyMaterial.js: the jelly's surface and its vertex deformation (owner: shader agent).
// Jelly mesh local frame: +Y up the bell axis, origin at the bell rim (y≈0), bell top y≈0.63,
// bell radius ≈0.48, tentacles from y≈0.02 down to y≈-0.19, face on +Z. Units: model units.
import * as THREE from 'three';

/**
 * @param {THREE.Material} src the GLB material (src.map = the painted texture)
 * @returns {{material: THREE.Material, update(drive): void}}
 *   drive = {time, pulse, phase, lag: {x, y}, squash}
 */
export function makeJellyMaterial(src) {
  const m = new THREE.MeshStandardMaterial({ map: src.map, roughness: 0.55, metalness: 0, envMapIntensity: 0.55 });
  m.emissiveMap = src.map; m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = 0.28; // keep the pastel paint bright
  m.side = THREE.DoubleSide;
  const U = { uTime: { value: 0 }, uPulse: { value: 0 }, uLag: { value: new THREE.Vector2() }, uSquash: { value: 1 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'uniform float uTime, uPulse, uSquash; uniform vec2 uLag;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      vec3 transformed = position;
      float h = position.y;
      float bell = smoothstep(-0.08, 0.2, h);
      // contraction: the bell narrows and lengthens; the rim narrows most
      float rim = 1.0 - smoothstep(0.0, 0.55, h);
      transformed.xz *= 1.0 - uPulse * bell * (0.06 + 0.1 * rim);
      transformed.y += uPulse * 0.07 * bell * smoothstep(0.0, 0.6, h);
      // tentacles: 0 at the rim, 1 at the tips
      float t = smoothstep(0.03, -0.2, h);
      float t2 = t * t;
      transformed.x += t2 * (sin(uTime * 2.6 + h * 16.0 + position.z * 7.0) * 0.035 - uLag.x * 0.12);
      transformed.z += t2 * (cos(uTime * 2.2 + h * 13.0 + position.x * 7.0) * 0.035);
      transformed.y += t * (uPulse * 0.05 - uLag.y * 0.04);
      transformed.xz *= 1.0 + t * uPulse * 0.12; // tips flare as the bell squeezes
      transformed.y *= uSquash;
      transformed.xz *= inversesqrt(uSquash);
    `);
  };
  return {
    material: m,
    update(d) {
      U.uTime.value = d.time; U.uPulse.value = d.pulse; U.uSquash.value = d.squash;
      U.uLag.value.set(d.lag.x, d.lag.y);
    },
  };
}
