// spout.js: the little puff of sparkly mist the narwhal blows from its blowhole (one draw call).
// Kinds of particle: 0 droplet (a tiny glassy bead with a highlight), 1 twinkle (a 4-point sparkle in
// a pastel tint), 2 mist (a soft cloud puff that swells and fades). Drawn as points with their own
// shader so they read on the light desktop (tinted, with a deeper rim) and on the dark sea.
//
// makeSpout(scene) → { puff(pos, up, size, amount), update(dt) }
//   puff: pos = blowhole (world), up = the body's up (world, unit), amount 0..1 (0.3 sleepy mini puff)
import * as THREE from 'three';

const N = 90;
const TINTS = ['#9fe3ff', '#ffc0d8', '#d4c4ff', '#bff3dd', '#fff0b0'].map((h) => new THREE.Color(h));

const VERT = /* glsl */`
attribute float aSize, aAlpha, aKind;
attribute vec3 aColor;
uniform float uViewH;
varying float vAlpha, vKind;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * projectionMatrix[1][1] * 0.5 * uViewH / max(0.1, -mv.z);
  vAlpha = aAlpha; vKind = aKind; vColor = aColor;
}`;
const FRAG = /* glsl */`
varying float vAlpha, vKind;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0; p.y = -p.y;
  float r = length(p);
  vec4 c;
  if (vKind < 0.5) {
    // droplet: clear centre, tinted rim, a white glint up-left
    float disc = 1.0 - smoothstep(0.78, 1.0, r);
    float rim = smoothstep(0.45, 0.85, r) * disc;
    float hl = 1.0 - smoothstep(0.1, 0.26, length(p - vec2(-0.32, 0.34)));
    vec3 col = mix(mix(vec3(1.0), vColor, 0.45), vColor * 0.8, rim);
    c = vec4(mix(col, vec3(1.0), hl), (0.62 + 0.3 * rim + 0.5 * hl) * disc);
  } else if (vKind < 1.5) {
    // twinkle: 4 soft points around a white core, a faint halo of the tint
    float ax = abs(p.x), ay = abs(p.y);
    float star = 1.0 - smoothstep(0.0, 0.09, min(ax * (0.2 + ay * 3.0), ay * (0.2 + ax * 3.0)) );
    star *= 1.0 - smoothstep(0.7, 1.0, r);
    float core = 1.0 - smoothstep(0.0, 0.3, r);
    float halo = (1.0 - smoothstep(0.0, 0.8, r)) * 0.35;
    vec3 col = mix(vColor * 0.8, vec3(1.0), max(core, 0.5 * star));
    c = vec4(col, max(max(star, core), halo));
  } else {
    // mist: a soft cloud puff
    float a = exp(-r * r * 3.0) * (1.0 - smoothstep(0.8, 1.0, r));
    c = vec4(mix(vColor, vec3(1.0), 0.4), a * 0.8);
  }
  gl_FragColor = vec4(c.rgb, c.a * vAlpha);
  if (gl_FragColor.a < 0.004) discard;
}`;

export function makeSpout(scene) {
  const geo = new THREE.BufferGeometry();
  const P = new Float32Array(N * 3), S = new Float32Array(N), A = new Float32Array(N), K = new Float32Array(N), C = new Float32Array(N * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(S, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(A, 1));
  geo.setAttribute('aKind', new THREE.BufferAttribute(K, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(C, 3));
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uViewH: { value: 800 } }, transparent: true, depthWrite: false });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; points.renderOrder = 9;
  const vh = new THREE.Vector2();
  points.onBeforeRender = (renderer) => { renderer.getDrawingBufferSize(vh); mat.uniforms.uViewH.value = vh.y; };
  scene.add(points);

  const parts = Array.from({ length: N }, () => ({ live: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, life: 1, size: 0.05, kind: 0, ph: 0, grow: 0 }));
  let cursor = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const side = new THREE.Vector3();
  function spawn(o) {
    const p = parts[cursor]; cursor = (cursor + 1) % N;
    Object.assign(p, { live: true, age: 0, ph: rnd(0, 6.3) }, o);
    const t = TINTS[Math.floor(Math.random() * TINTS.length)];
    C[(cursor + N - 1) % N * 3] = t.r; C[(cursor + N - 1) % N * 3 + 1] = t.g; C[(cursor + N - 1) % N * 3 + 2] = t.b;
    return p;
  }

  function puff(pos, up, size, amount = 1) {
    side.set(-up.y, up.x, 0).normalize();
    const n = Math.round(8 + 20 * amount);
    for (let i = 0; i < n; i++) {
      const spread = rnd(-0.5, 0.5), sp = rnd(1.2, 2.4) * (0.45 + 0.55 * amount) * size;
      const p = spawn({ kind: Math.random() < 0.42 ? 1 : 0, life: rnd(0.7, 1.3) * (0.7 + 0.3 * amount), size: (Math.random() < 0.5 ? rnd(0.06, 0.09) : rnd(0.09, 0.14)) * size, grow: 0 });
      p.pos.copy(pos).addScaledVector(side, rnd(-0.02, 0.02) * size);
      p.pos.z += 0.04 * size;
      p.vel.copy(up).multiplyScalar(sp).addScaledVector(side, spread * sp * 0.75);
      p.vel.z = rnd(0, 0.25) * size;
      p.delay = rnd(0, 0.18);
    }
    // the mist cloud at the top of the fountain
    const m = Math.round(3 + 4 * amount);
    for (let i = 0; i < m; i++) {
      const p = spawn({ kind: 2, life: rnd(0.9, 1.4), size: rnd(0.22, 0.34) * size * (0.6 + 0.4 * amount), grow: 1.2 });
      p.pos.copy(pos);
      p.vel.copy(up).multiplyScalar(rnd(0.7, 1.2) * (0.5 + 0.5 * amount) * size).addScaledVector(side, rnd(-0.3, 0.3) * size);
      p.delay = rnd(0.05, 0.2);
    }
  }

  function update(dt) {
    for (let i = 0; i < N; i++) {
      const p = parts[i];
      if (!p.live) { A[i] = 0; S[i] = 0; continue; }
      if (p.delay > 0) { p.delay -= dt; A[i] = 0; P[i * 3] = p.pos.x; P[i * 3 + 1] = p.pos.y; P[i * 3 + 2] = p.pos.z; continue; }
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) { p.live = false; A[i] = 0; continue; }
      // rises, slows under the water's drag, droplets arc over and drift down a little
      const drag = p.kind === 2 ? 3.2 : 2.2;
      p.vel.multiplyScalar(Math.exp(-drag * dt));
      if (p.kind === 0) p.vel.y -= 0.9 * dt * (p.size / 0.05);
      p.vel.x += Math.sin(p.age * 5 + p.ph) * 0.05 * dt;
      p.pos.addScaledVector(p.vel, dt);
      P[i * 3] = p.pos.x; P[i * 3 + 1] = p.pos.y; P[i * 3 + 2] = p.pos.z;
      const pop = Math.min(1, p.age / 0.08);
      S[i] = p.size * (p.kind === 2 ? 0.5 + p.grow * k : 0.6 + 0.4 * pop) * (p.kind === 1 ? 0.8 + 0.4 * Math.sin(p.age * 18 + p.ph) ** 2 : 1);
      A[i] = pop * (1 - k * k) * (p.kind === 2 ? 1 - k : 1);
      K[i] = p.kind;
    }
    for (const n of ['position', 'aSize', 'aAlpha', 'aKind', 'aColor']) geo.attributes[n].needsUpdate = true;
  }
  return { points, puff, update };
}
