// song.js: the whale's airy little effects, all in one draw call of point sprites:
//   0 droplet  a glassy spout bead with a highlight          (spout)
//   1 twinkle  a 4-point sparkle                             (spout)
//   2 mist     a soft cloud puff that swells and fades       (spout)
//   3 note     a floating musical-note bubble (♪ / ♫)        (song)
//   4 ripple   a soft ring that widens and fades             (song, the belly-flop splash)
//   5 heart    a heart-shaped puff of mist                   (the happy spout)
// Tinted pastel with a deeper rim so they read on the light desktop and on the dark sea.
//
// makeSong(scene) → { points, puff(pos, up, size, amount, heart), note(pos, size, sleepy), ripple(pos, size, big), update(dt) }
import * as THREE from 'three';

const N = 120;
const TINTS = ['#b9a8ff', '#9fdcff', '#ffc0d8', '#c8f0e0', '#fff0b8'].map((h) => new THREE.Color(h));
const HEART = new THREE.Color('#ff9cc0');

const VERT = /* glsl */`
attribute float aSize, aAlpha, aKind, aSpin;
attribute vec3 aColor;
uniform float uViewH;
varying float vAlpha, vKind, vSpin;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * projectionMatrix[1][1] * 0.5 * uViewH / max(0.1, -mv.z);
  vAlpha = aAlpha; vKind = aKind; vColor = aColor; vSpin = aSpin;
}`;
const FRAG = /* glsl */`
varying float vAlpha, vKind, vSpin;
varying vec3 vColor;
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float sdEll(vec2 p, vec2 r) { return (length(p / r) - 1.0) * min(r.x, r.y); }
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0; p.y = -p.y;
  float r = length(p);
  vec4 c;
  if (vKind < 0.5) {
    float disc = 1.0 - smoothstep(0.78, 1.0, r);
    float rim = smoothstep(0.45, 0.85, r) * disc;
    float hl = 1.0 - smoothstep(0.1, 0.26, length(p - vec2(-0.32, 0.34)));
    vec3 col = mix(mix(vec3(1.0), vColor, 0.45), vColor * 0.8, rim);
    c = vec4(mix(col, vec3(1.0), hl), (0.62 + 0.3 * rim + 0.5 * hl) * disc);
  } else if (vKind < 1.5) {
    float ax = abs(p.x), ay = abs(p.y);
    float star = 1.0 - smoothstep(0.0, 0.09, min(ax * (0.2 + ay * 3.0), ay * (0.2 + ax * 3.0)));
    star *= 1.0 - smoothstep(0.7, 1.0, r);
    float core = 1.0 - smoothstep(0.0, 0.3, r);
    float halo = (1.0 - smoothstep(0.0, 0.8, r)) * 0.35;
    c = vec4(mix(vColor * 0.8, vec3(1.0), max(core, 0.5 * star)), max(max(star, core), halo));
  } else if (vKind < 2.5) {
    float a = exp(-r * r * 3.0) * (1.0 - smoothstep(0.8, 1.0, r));
    c = vec4(mix(vColor, vec3(1.0), 0.4), a * 0.8);
  } else if (vKind < 3.5) {
    // a note inside a soft bubble: a round bubble film, a deeper note, a glint
    float cs = cos(vSpin), sn = sin(vSpin);
    vec2 q = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs) * 1.25;
    float d;
    if (vKind < 3.12) {
      // ♪ one head, a stem and a curled flag
      float head = sdEll(vec2(q.x + 0.16, q.y + 0.38) * mat2(0.94, 0.34, -0.34, 0.94), vec2(0.22, 0.15));
      float stem = sdBox(q - vec2(0.04, 0.08), vec2(0.035, 0.44));
      vec2 fq = q - vec2(0.2, 0.36);
      float flag = max(abs(length(fq - vec2(-0.02, 0.3)) - 0.24) - 0.045, -fq.x + 0.0);
      flag = max(flag, fq.y - 0.32);
      d = min(min(head, stem), flag);
    } else {
      // ♫ two heads joined by a beam
      float h1 = sdEll(vec2(q.x + 0.34, q.y + 0.4) * mat2(0.94, 0.34, -0.34, 0.94), vec2(0.17, 0.12));
      float h2 = sdEll(vec2(q.x - 0.22, q.y + 0.3) * mat2(0.94, 0.34, -0.34, 0.94), vec2(0.17, 0.12));
      float s1 = sdBox(q - vec2(-0.21, 0.02), vec2(0.03, 0.4));
      float s2 = sdBox(q - vec2(0.35, 0.1), vec2(0.03, 0.38));
      vec2 bq = q - vec2(0.07, 0.42); bq = vec2(bq.x * 0.98 + bq.y * 0.2, -bq.x * 0.2 + bq.y * 0.98);
      float beam = sdBox(bq, vec2(0.3, 0.06));
      d = min(min(min(h1, h2), min(s1, s2)), beam);
    }
    float aa = fwidth(d) + 1e-3;
    float note = 1.0 - smoothstep(-aa, aa, d);
    float edge = 1.0 - smoothstep(-aa, aa, d - 0.05);
    float bub = (1.0 - smoothstep(0.86, 1.0, r));
    float film = smoothstep(0.62, 0.95, r) * bub * 0.55 + 0.1 * bub;
    float hl = 1.0 - smoothstep(0.06, 0.16, length(p - vec2(-0.45, 0.45)));
    vec3 ink = vColor * 0.62;
    vec3 col = mix(mix(vec3(1.0), vColor, 0.5), ink, note);
    col = mix(col, vec3(1.0), (edge - note) * 0.8);
    col = mix(col, vec3(1.0), hl);
    c = vec4(col, max(max(film, edge * 0.95), hl));
  } else if (vKind < 4.5) {
    // a soft ring
    float ring = exp(-pow((r - 0.8) / 0.07, 2.0));
    c = vec4(mix(vColor, vec3(1.0), 0.45), ring * 0.75);
  } else {
    // a heart-shaped puff: a soft heart of mist with a brighter rim and a glint
    vec2 q = vec2(p.x, p.y + 0.12) * 1.25;
    q.y -= sqrt(abs(q.x)) * 0.55;
    float d = length(q) - 0.72;
    float aa = 0.08;
    float body = 1.0 - smoothstep(-aa, aa, d);
    float rim = exp(-pow((d + 0.08) / 0.1, 2.0));
    float hl = 1.0 - smoothstep(0.06, 0.16, length(p - vec2(-0.32, 0.3)));
    vec3 col = mix(mix(vColor, vec3(1.0), 0.35), vColor * 0.9, rim);
    c = vec4(mix(col, vec3(1.0), hl), max(body * 0.6 + rim * 0.35, hl * body));
  }
  gl_FragColor = vec4(c.rgb, c.a * vAlpha);
  if (gl_FragColor.a < 0.004) discard;
}`;

export function makeSong(scene) {
  const geo = new THREE.BufferGeometry();
  const P = new Float32Array(N * 3), S = new Float32Array(N), A = new Float32Array(N), K = new Float32Array(N), C = new Float32Array(N * 3), R = new Float32Array(N);
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(S, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(A, 1));
  geo.setAttribute('aKind', new THREE.BufferAttribute(K, 1));
  geo.setAttribute('aSpin', new THREE.BufferAttribute(R, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(C, 3));
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uViewH: { value: 800 } }, transparent: true, depthWrite: false });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false; points.renderOrder = 9;
  const vh = new THREE.Vector2();
  points.onBeforeRender = (renderer) => { renderer.getDrawingBufferSize(vh); mat.uniforms.uViewH.value = vh.y; };
  scene.add(points);

  const parts = Array.from({ length: N }, () => ({ live: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, life: 1, size: 0.05, kind: 0, ph: 0, grow: 0, delay: 0, spin: 0, spinV: 0 }));
  let cursor = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const side = new THREE.Vector3();
  function spawn(o, tint) {
    const i = cursor; cursor = (cursor + 1) % N;
    const p = parts[i];
    Object.assign(p, { live: true, age: 0, ph: rnd(0, 6.3), delay: 0, spin: 0, spinV: 0, grow: 0, variant: 0 }, o);
    const t = tint ?? TINTS[Math.floor(Math.random() * TINTS.length)];
    C[i * 3] = t.r; C[i * 3 + 1] = t.g; C[i * 3 + 2] = t.b;
    return p;
  }

  function puff(pos, up, size, amount = 1, heart = false) {
    side.set(-up.y, up.x, 0).normalize();
    const n = Math.round(6 + 16 * amount);
    for (let i = 0; i < n; i++) {
      const spread = rnd(-0.5, 0.5), sp = rnd(1.1, 2.1) * (0.45 + 0.55 * amount) * size;
      const p = spawn({ kind: Math.random() < 0.4 ? 1 : 0, life: rnd(0.7, 1.3) * (0.7 + 0.3 * amount), size: (Math.random() < 0.5 ? rnd(0.06, 0.09) : rnd(0.09, 0.14)) * size });
      p.pos.copy(pos).addScaledVector(side, rnd(-0.02, 0.02) * size); p.pos.z += 0.04 * size;
      p.vel.copy(up).multiplyScalar(sp).addScaledVector(side, spread * sp * 0.75);
      p.vel.z = rnd(0, 0.25) * size;
      p.delay = rnd(0, 0.18);
    }
    const m = Math.round(3 + 3 * amount);
    for (let i = 0; i < m; i++) {
      const p = spawn({ kind: 2, life: rnd(0.9, 1.4), size: rnd(0.22, 0.34) * size * (0.6 + 0.4 * amount), grow: 1.2 });
      p.pos.copy(pos);
      p.vel.copy(up).multiplyScalar(rnd(0.7, 1.2) * (0.5 + 0.5 * amount) * size).addScaledVector(side, rnd(-0.3, 0.3) * size);
      p.delay = rnd(0.05, 0.2);
    }
    if (heart) {
      // the heart rises out of the top of the fountain, swells and floats away
      const p = spawn({ kind: 5, life: 2.0, size: 0.42 * size, grow: 0.5 }, HEART);
      p.pos.copy(pos).addScaledVector(up, 0.12 * size); p.pos.z += 0.08 * size;
      p.vel.copy(up).multiplyScalar(1.2 * size);
      p.delay = 0.12;
    }
  }
  function note(pos, size, sleepy = false) {
    const p = spawn({ kind: 3, life: sleepy ? rnd(2.4, 3.2) : rnd(2.6, 3.6), size: (sleepy ? rnd(0.13, 0.17) : rnd(0.17, 0.24)) * size, spin: rnd(-0.35, 0.35), spinV: rnd(-0.3, 0.3), variant: Math.random() < 0.5 ? 0 : 0.25 });
    p.pos.copy(pos); p.pos.z += 0.1 * size;
    p.vel.set(rnd(-0.15, 0.15) * size, rnd(0.35, 0.55) * size * (sleepy ? 0.6 : 1), 0.05 * size);
    return p;
  }
  function ripple(pos, size, big = 0.5) {
    const p = spawn({ kind: 4, life: 1.6 + big, size: (0.3 + 0.3 * big) * size, grow: 2.2 + 1.5 * big });
    p.pos.copy(pos); p.pos.z += 0.05 * size;
    p.vel.set(0, 0.06 * size, 0);
  }

  function update(dt) {
    for (let i = 0; i < N; i++) {
      const p = parts[i];
      if (!p.live) { A[i] = 0; S[i] = 0; continue; }
      if (p.delay > 0) { p.delay -= dt; A[i] = 0; P[i * 3] = p.pos.x; P[i * 3 + 1] = p.pos.y; P[i * 3 + 2] = p.pos.z; continue; }
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) { p.live = false; A[i] = 0; continue; }
      const floaty = p.kind >= 3;
      const drag = p.kind === 2 ? 3.2 : floaty ? 0.6 : 2.2;
      p.vel.multiplyScalar(Math.exp(-drag * dt));
      if (p.kind === 0) p.vel.y -= 0.9 * dt * (p.size / 0.05);
      if (p.kind === 3) p.vel.y += 0.12 * dt; // a bubble keeps rising
      p.vel.x += Math.sin(p.age * (floaty ? 1.8 : 5) + p.ph) * (floaty ? 0.12 : 0.05) * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.spin += p.spinV * dt + (p.kind === 3 ? Math.sin(p.age * 2.2 + p.ph) * 0.4 * dt : 0);
      P[i * 3] = p.pos.x; P[i * 3 + 1] = p.pos.y; P[i * 3 + 2] = p.pos.z;
      const pop = Math.min(1, p.age / (floaty ? 0.25 : 0.08));
      const ease = pop * pop * (3 - 2 * pop);
      let s = p.size;
      if (p.kind === 2) s *= 0.5 + p.grow * k;
      else if (p.kind === 4) s *= 0.4 + p.grow * Math.sqrt(k);
      else if (p.kind === 5) s *= (0.3 + 0.7 * ease) * (1 + p.grow * k) * (1 + 0.06 * Math.sin(p.age * 9));
      else if (p.kind === 3) s *= (0.4 + 0.6 * ease) * (1 + 0.05 * Math.sin(p.age * 4 + p.ph));
      else s *= 0.6 + 0.4 * pop;
      if (p.kind === 1) s *= 0.8 + 0.4 * Math.sin(p.age * 18 + p.ph) ** 2;
      S[i] = s;
      A[i] = p.kind === 2 ? pop * (1 - k * k) * (1 - k) : p.kind === 4 ? pop * (1 - k) * (1 - k) : p.kind >= 3 ? ease * (1 - Math.pow(k, 3)) : pop * (1 - k * k);
      K[i] = p.kind + (p.kind === 3 ? p.variant : 0); R[i] = p.spin;
    }
    for (const n of ['position', 'aSize', 'aAlpha', 'aKind', 'aSpin', 'aColor']) geo.attributes[n].needsUpdate = true;
  }
  return { points, puff, note, ripple, update };
}
