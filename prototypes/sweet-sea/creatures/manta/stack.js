// stack.js: the crepe manta's home, a little stack of crepes on a pastel plate, with a swirl of
// whipped cream and berries on the side (procedural). The manta lies on top like the top crepe.
// Frame: the group's origin is the bottom centre on the taskbar; the plate is a little oval so it
// reads from the front.
//
// makeStack() → { group, pick, SEAT_Y, bump(a), update(dt, {home}) }
import * as THREE from 'three';
import { CREPE_GLSL, TONE_GLSL } from './crepe.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const PLATE_R = 0.62, PLATE_H = 0.055, LAYER = 0.052, LAYERS = 6, CREPE_R = 0.44;
export const SEAT_Y = PLATE_H + LAYERS * LAYER + 0.02;

const KU = { uKnee: { value: 0.52 }, uSat: { value: 1.3 } };
function toned(mat, key, glow = 0.14, extraFrag = null) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, KU);
    if (extraFrag) extraFrag(sh);
    sh.fragmentShader = 'uniform float uKnee, uSat;\n' + sh.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(3)};`)
      .replace('#include <opaque_fragment>', TONE_GLSL + '#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

/* the plate: a shallow dish, white with a pink rim band */
function plateGeometry() {
  const pts = [];
  const prof = [[0, 0.012], [0.4, 0.012], [0.48, 0.02], [0.56, 0.045], [0.6, PLATE_H], [0.615, PLATE_H], [0.62, PLATE_H - 0.012], [0.58, 0.02], [0.42, 0.0], [0.2, 0.0], [0.001, 0.0]];
  for (const [r, y] of prof) pts.push(new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 72);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  const white = new THREE.Color('#fffaf6'), pink = new THREE.Color('#ffb3c9'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i));
    c.copy(white).lerp(pink, smooth(0.5, 0.56, r));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/* the crepes: soft folded rounds, each a thin puck whose edge sags and ruffles a little */
function stackGeometry() {
  // rings along the profile (t: 0 top centre .. 0.4 rim .. 0.6 .. 1 bottom centre): the gently
  // sagging top and the flat underside need few, the rolled rim most
  const NA = 54;
  const RIM = [0.4, 0.433, 0.467, 0.5, 0.533, 0.567, 0.6, 0.7, 1];
  const TOP = [0, 0.1, 0.2, 0.3, 0.36];
  const pos = [], idx = [], lay = [];
  const rand = rng(11);
  for (let L = 0; L < LAYERS; L++) {
    const base = pos.length / 3;
    const R = CREPE_R * (1 + (rand() - 0.5) * 0.06), off = [(rand() - 0.5) * 0.04, (rand() - 0.5) * 0.03];
    const ph = rand() * 6.28, y0 = PLATE_H + L * LAYER;
    const ts = [...TOP, ...RIM], NP = ts.length - 1;
    for (let i = 0; i <= NA; i++) {
      const a = (i / NA) * Math.PI * 2;
      const ruff = 1 + 0.035 * Math.sin(a * 5 + ph) + 0.02 * Math.sin(a * 9 + ph * 2);
      const sag = 0.012 + 0.012 * Math.sin(a * 3 + ph);
      for (let j = 0; j <= NP; j++) {
        const t = ts[j];
        let r, y;
        if (t < 0.4) { const u = t / 0.4; r = u * 0.9; y = LAYER * 0.98 - sag * u * u; }
        else if (t < 0.6) { const u = (t - 0.4) / 0.2; const ang = u * Math.PI; r = 0.9 + 0.1 * Math.sin(ang); y = LAYER * 0.5 + LAYER * 0.48 * Math.cos(ang) - sag; }
        else { const u = (t - 0.6) / 0.4; r = 0.9 * (1 - u); y = 0.002 - sag * (1 - u) * (1 - u) * 0.6; }
        const rr = r * R * (r > 0.5 ? ruff : 1 + (ruff - 1) * r * 2);
        pos.push(Math.cos(a) * rr + off[0], y0 + Math.max(0.0, y), Math.sin(a) * rr * 0.92 + off[1]);
        lay.push(L);
        if (i < NA && j < NP) { const q = base + i * (NP + 1) + j, b = q + NP + 1; idx.push(q, q + 1, b, b, q + 1, b + 1); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aLayer', new THREE.Float32BufferAttribute(lay, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* whipped cream: a piped star swirl */
function creamGeometry() {
  const N = 14, pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const r = 0.11 * Math.pow(1 - t, 0.75) * (1 + 0.25 * Math.sin(t * Math.PI * 3.2) * (1 - t)) + 0.002;
    pts.push(new THREE.Vector2(r, t * 0.17));
  }
  const g = new THREE.LatheGeometry(pts, 64);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x) + y * 18; // twisted ridges
    const k = 1 + 0.16 * Math.cos(a * 8) * smooth(0.0, 0.03, y);
    p.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/* a strawberry: a soft rounded cone, seeds painted in the shader */
function berryGeometry() {
  const N = 14, pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N; // 0 tip .. 1 top
    const r = 0.055 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5) ** 0.9 * (1 - 0.35 * smooth(0.8, 1, t)) + 0.001;
    pts.push(new THREE.Vector2(r, t * 0.11));
  }
  return new THREE.LatheGeometry(pts, 24);
}

function shadowMesh() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 12; i++) { const x = i / 12; gr.addColorStop(x, `rgba(90,70,110,${(0.3 * Math.exp(-x * x / 0.3) * (1 - x ** 4)).toFixed(3)})`); }
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.position.set(0, 0.005, 0.05); m.renderOrder = -1; m.raycast = () => {};
  return m;
}

export function makeStack() {
  const group = new THREE.Group();
  const squashG = new THREE.Group();
  group.add(shadowMesh(), squashG);

  const plate = new THREE.Mesh(plateGeometry(), toned(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.15, envMapIntensity: 0.7 }), 'manta-plate', 0.12));
  plate.scale.set(1, 1, 0.8);

  const crepeMat = toned(new THREE.MeshPhysicalMaterial({ roughness: 0.62, sheen: 0.3, sheenColor: new THREE.Color('#ffe2b0'), sheenRoughness: 0.6, envMapIntensity: 0.55 }), 'manta-stack', 0.14, (sh) => {
    sh.vertexShader = 'attribute float aLayer;\nvarying vec3 vLoc;\nvarying float vLayer;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vLayer = aLayer;');
    sh.fragmentShader = 'varying vec3 vLoc;\nvarying float vLayer;\n' + CREPE_GLSL + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        // each crepe its own lace; the pan side out on top, a paler folded edge
        float side = smoothstep(0.3, 0.9, abs(vNormal.y));
        vec3 col = crepeColor(vLoc.xz * 1.1 + vLayer * 3.7 + vec2(0.0, vLoc.y * 3.0), 0.55 + 0.45 * side);
        col *= 1.0 - 0.07 * (5.0 - vLayer) / 5.0;
        // strawberry sauce poured over the top, running down the sides in drips
        float ang = atan(vLoc.z, vLoc.x);
        float drip = 0.012 + 0.05 * pow(max(0.0, sin(ang * 4.0 + 0.7)), 6.0) + 0.03 * pow(max(0.0, sin(ang * 7.0 + 2.1)), 8.0);
        float topY = ${(PLATE_H + LAYERS * LAYER).toFixed(4)};
        float sauce = smoothstep(topY - drip - 0.004, topY - drip + 0.004, vLoc.y);
        col = mix(col, vec3(0.93, 0.32, 0.48), sauce);
        diffuseColor.rgb = col;
      }`);
  });
  const stack = new THREE.Mesh(stackGeometry(), crepeMat);

  const cream = new THREE.InstancedMesh(creamGeometry(), toned(new THREE.MeshPhysicalMaterial({ color: '#fffaf2', roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color('#ffffff'), envMapIntensity: 0.6 }), 'manta-cream', 0.18), 2);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  cream.setMatrixAt(0, m4.compose(new THREE.Vector3(-0.44, PLATE_H - 0.01, 0.26), q.identity(), sc.setScalar(1)));
  cream.setMatrixAt(1, m4.compose(new THREE.Vector3(0.47, PLATE_H - 0.01, 0.2), q.identity(), sc.setScalar(0.78)));

  const berryMat = toned(new THREE.MeshPhysicalMaterial({ color: '#ff5d7e', roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2, envMapIntensity: 0.7 }), 'manta-berry', 0.14, (sh) => {
    sh.vertexShader = 'varying vec3 vLoc;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;');
    sh.fragmentShader = 'varying vec3 vLoc;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        // little golden seeds in a diamond lattice, a paler shoulder under the leaves
        float a = atan(vLoc.z, vLoc.x) * 4.0;
        vec2 g = vec2(a + vLoc.y * 40.0, a - vLoc.y * 40.0) / 1.2;
        vec2 f = fract(g) - 0.5;
        float seed = 1.0 - smoothstep(0.08, 0.16, length(f));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.72, 0.78), smoothstep(0.07, 0.11, vLoc.y) * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.9, 0.55), seed * 0.8 * smoothstep(0.1, 0.06, vLoc.y));
      }`);
  });
  const berries = new THREE.InstancedMesh(berryGeometry(), berryMat, 3);
  const leafMat = toned(new THREE.MeshStandardMaterial({ color: '#8fd99a', roughness: 0.5 }), 'manta-leaf', 0.18);
  const leafGeo = new THREE.ConeGeometry(0.045, 0.025, 5, 1, true); leafGeo.translate(0, 0.0125, 0);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, 3);
  const berrySpots = [[-0.27, 0.4, 1.35, 0.95], [0.3, 0.38, -1.4, 0.85], [-0.56, 0.1, 1.2, 0.8]];
  berrySpots.forEach(([x, z, roll, s], i) => {
    // lying on its side on the plate, tip pointing sideways, turned a little toward the viewer
    q.setFromEuler(new THREE.Euler(0.35, 0, roll, 'YXZ'));
    const p0 = new THREE.Vector3(x, PLATE_H + 0.03 * s, z);
    berries.setMatrixAt(i, m4.compose(p0, q, sc.setScalar(s)));
    const top = new THREE.Vector3(0, 0.105 * s, 0).applyQuaternion(q).add(p0);
    leaves.setMatrixAt(i, m4.compose(top, q, sc.setScalar(s)));
  });

  squashG.add(plate, stack, cream, berries, leaves);
  for (const o of [cream, berries, leaves]) o.raycast = () => {};

  // a soft invisible click target over the stack and plate
  const pick = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.62, SEAT_Y + 0.05, 16), new THREE.MeshBasicMaterial({ visible: false }));
  pick.position.y = (SEAT_Y + 0.05) / 2;
  group.add(pick);

  const sq = { x: 1, v: 0 }, wob = { x: 0, v: 0 };
  function bump(a) { sq.v -= 0.8 * a; wob.v += 1.4 * a * (Math.random() < 0.5 ? -1 : 1); }
  function update(dt, o) {
    const n = Math.ceil(dt / 0.01), h = dt / n;
    const rest = o.home ? 0.985 : 1; // a little weight when the manta lies on top
    for (let i = 0; i < n; i++) {
      sq.v += (-(sq.x - rest) * 240 - sq.v * 8) * h; sq.x += sq.v * h;
      wob.v += (-wob.x * 160 - wob.v * 7) * h; wob.x += wob.v * h;
    }
    sq.x = THREE.MathUtils.clamp(sq.x, 0.82, 1.15);
    squashG.scale.set(1 + (1 - sq.x) * 0.5, sq.x, 1 + (1 - sq.x) * 0.5);
    squashG.rotation.z = wob.x * 0.035;
  }
  return { group, pick, bump, update, squash: () => sq.x };
}
